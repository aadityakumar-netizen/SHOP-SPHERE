import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { MongoMemoryReplSet } from 'mongodb-memory-server-core';
import mongoose from 'mongoose';

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return Number(sorted[idx].toFixed(2));
}

async function measure(label, fn, iterations = 30) {
  const times = [];
  for (let i = 0; i < iterations; i += 1) {
    const t0 = performance.now();
    await fn();
    times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  return {
    label,
    iterations,
    p50Ms: percentile(times, 50),
    p95Ms: percentile(times, 95),
    p99Ms: percentile(times, 99),
    minMs: Number(times[0].toFixed(2)),
    maxMs: Number(times[times.length - 1].toFixed(2)),
  };
}

async function runScenario(name, { productCount, userCount, interactionCount, orderCount }, deps) {
  const { Product, User, Order, UserInteraction, recService } = deps;
  await Promise.all([
    Product.deleteMany({}),
    User.deleteMany({}),
    Order.deleteMany({}),
    UserInteraction.deleteMany({}),
  ]);
  recService.clearRecommendationCache();

  const categories = ['Audio', 'Wearables', 'Electronics', 'Photography', 'Accessories'];
  const products = await Product.insertMany(
    Array.from({ length: productCount }, (_, i) => ({
      name: `Bench ${categories[i % categories.length]} Product ${i + 1}`,
      slug: `bench-${name}-${categories[i % categories.length].toLowerCase()}-${i + 1}`,
      category: categories[i % categories.length],
      description: `High performance ${categories[i % categories.length].toLowerCase()} gear with wireless connectivity, durable build, and everyday utility.`,
      pricePaise: 99900 + (i % 10) * 50000,
      imageUrl: `/bench-${i + 1}.jpg`,
      stock: 20,
      rating: 4.1 + (i % 9) * 0.1,
      numReviews: 20 + i * 3,
    }))
  );

  const users = await User.insertMany(
    Array.from({ length: userCount }, (_, i) => ({
      name: `Bench User ${i + 1}`,
      email: `bench-${name}-${i + 1}@example.com`,
      passwordHash: randomUUID(),
    }))
  );

  const now = Date.now();
  const interactions = Array.from({ length: interactionCount }, (_, i) => {
    const p = products[i % products.length];
    return {
      user: users[i % users.length]._id,
      eventType: i % 4 === 0 ? 'add_to_cart' : 'view',
      product: p._id,
      category: p.category,
      dedupeKey: `bench:${name}:${i}:${randomUUID()}`,
      createdAt: new Date(now - (i % 30) * 24 * 60 * 60 * 1000),
    };
  });
  await UserInteraction.insertMany(interactions);

  const address = {
    fullName: 'Bench Shopper',
    phone: '9876543210',
    street: '1 Bench Rd',
    city: 'Delhi',
    state: 'Delhi',
    postalCode: '110001',
  };
  const orders = Array.from({ length: orderCount }, (_, i) => {
    const p1 = products[i % products.length];
    const p2 = products[(i + 1) % products.length];
    return {
      user: users[i % users.length]._id,
      orderItems: [p1, p2].map((p) => ({
        product: p._id,
        name: p.name,
        imageUrl: p.imageUrl,
        quantity: 1,
        pricePaise: p.pricePaise,
        lineTotalPaise: p.pricePaise,
      })),
      shippingAddress: address,
      subtotalPaise: p1.pricePaise + p2.pricePaise,
      shippingPaise: 0,
      totalAmountPaise: p1.pricePaise + p2.pricePaise,
      paymentMethod: i % 2 === 0 ? 'razorpay' : 'cod',
      paymentStatus: i % 2 === 0 ? 'paid' : 'pending',
      orderStatus: i % 2 === 0 ? 'processing' : 'placed',
      createdAt: new Date(now - (i % 30) * 24 * 60 * 60 * 1000),
    };
  });
  await Order.insertMany(orders);

  const targetUser = users[0];
  const anchor = products[0];

  // Warmup
  await recService.getPersonalizedRecommendations({ user: targetUser, limit: 8 });
  recService.clearRecommendationCache();

  const results = [];
  results.push(await measure('personalized (uncached)', async () => {
    recService.clearRecommendationCache();
    await recService.getPersonalizedRecommendations({ user: targetUser, limit: 8 });
  }, 25));

  await recService.getPersonalizedRecommendations({ user: targetUser, limit: 8 });
  results.push(await measure('personalized (micro-cached)', async () => {
    await recService.getPersonalizedRecommendations({ user: targetUser, limit: 8 });
  }, 50));

  results.push(await measure('similar (uncached)', async () => {
    recService.clearRecommendationCache();
    await recService.getSimilarProducts(String(anchor._id), { limit: 6 });
  }, 25));

  results.push(await measure('frequently-bought-together (uncached)', async () => {
    recService.clearRecommendationCache();
    await recService.getFrequentlyBoughtTogether(String(anchor._id), { limit: 4 });
  }, 25));

  results.push(await measure('trending (uncached)', async () => {
    recService.clearRecommendationCache();
    await recService.getTrendingProducts({ limit: 8, days: 30 });
  }, 25));

  results.push(await measure('recently-viewed', async () => {
    await recService.getRecentlyViewed({ user: targetUser, limit: 8 });
  }, 30));

  return {
    scenario: name,
    fixture: { productCount, userCount, interactionCount, orderCount },
    heapUsedMB: Number((process.memoryUsage().heapUsed / (1024 * 1024)).toFixed(2)),
    results,
  };
}

async function main() {
  const db = await MongoMemoryReplSet.create({
    replSet: {
      count: 1,
      args: process.platform === 'win32' ? [] : [
        '--nounixsocket', '--setParameter', 'diagnosticDataCollectionEnabled=false',
      ],
    },
  });

  Object.assign(process.env, {
    NODE_ENV: 'test',
    MONGODB_URI: db.getUri('shopsphere_rec_benchmark'),
    JWT_SECRET: randomUUID() + '-' + randomUUID(),
    RAZORPAY_KEY_ID: '',
    RAZORPAY_KEY_SECRET: randomUUID(),
    RAZORPAY_WEBHOOK_SECRET: randomUUID(),
    RESEND_API_KEY: '',
    EMAIL_FROM: '',
  });

  try {
    const [{ default: Product }, { default: User }, { default: Order }, { default: UserInteraction }, recService] =
      await Promise.all([
        import('../src/models/Product.js'),
        import('../src/models/User.js'),
        import('../src/models/Order.js'),
        import('../src/models/UserInteraction.js'),
        import('../src/services/recommendations/recommendation.service.js'),
      ]);

    await mongoose.connect(process.env.MONGODB_URI);
    await Promise.all([Product.init(), User.init(), Order.init(), UserInteraction.init()]);

    const deps = { Product, User, Order, UserInteraction, recService };
    const report = {
      nodeVersion: process.version,
      platform: process.platform,
      measuredAt: new Date().toISOString(),
      scenarios: [
        await runScenario('current-catalog-scale', { productCount: 17, userCount: 25, interactionCount: 300, orderCount: 60 }, deps),
        await runScenario('growth-scale', { productCount: 120, userCount: 80, interactionCount: 2000, orderCount: 300 }, deps),
      ],
    };

    console.log(JSON.stringify(report, null, 2));
  } finally {
    await mongoose.disconnect();
    await db.stop();
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
