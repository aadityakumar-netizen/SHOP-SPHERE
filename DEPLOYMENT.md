# ShopSphere — Production Deployment Guide

This guide describes the current production architecture: **MongoDB Atlas** for data and separate **Vercel** projects for the Express backend and React/Vite frontend.

---

## 1. Prerequisites

Before starting, ensure you have free accounts on:
1. [GitHub](https://github.com/)
2. [MongoDB Atlas](https://www.mongodb.com/cloud/atlas)
3. [Vercel](https://vercel.com/)
4. [Razorpay Dashboard](https://dashboard.razorpay.com/) (Test Mode)

---

## 2. GitHub Setup

Initialize git and push the repository to your GitHub account:

```powershell
# 1. Rename local master branch to main (standard default)
git branch -M main

# 2. Add your GitHub remote repository (replace with your GitHub URL)
git remote add origin https://github.com/<your-username>/shopsphere.git

# 3. Push all commits to GitHub
git push -u origin main
```

> **Security Check**: Verify on GitHub that `.env` files are NOT visible. Only `.env.example` templates and source code should be present.

---

## 3. MongoDB Atlas Database Setup

1. **Log in** to your [MongoDB Atlas Dashboard](https://cloud.mongodb.com/).
2. **Create a Free Cluster**:
   - Choose **Shared (M0 Free)**.
   - Provider: **AWS**, Region: closest to you (e.g. `ap-south-1` Mumbai).
   - Cluster Name: `ShopSphereCluster`.
3. **Database Access (User)**:
   - Go to **Security** &rarr; **Database Access** &rarr; **Add New Database User**.
   - Authentication Method: **Password**.
   - Username: `shopsphere_admin`.
   - Password: Click **Autogenerate Secure Password** (save this password safely).
   - Database User Privileges: **Read and write to any database**.
4. **Network Access (IP Whitelist)**:
   - Go to **Security** &rarr; **Network Access** &rarr; **Add IP Address**.
   - Select **Allow Access From Anywhere** (`0.0.0.0/0`) so that cloud platforms like Vercel can connect.
   - Click **Confirm**.
5. **Obtain Connection String**:
   - Go to **Deployment** &rarr; **Database** &rarr; Click **Connect** on your cluster.
   - Select **Drivers** &rarr; Driver: **Node.js**, Version: **5.5 or later**.
   - Copy the connection string. It will look like:
     ```text
     mongodb+srv://shopsphere_admin:<password>@shopspherecluster.xxxxxx.mongodb.net/shopsphere?retryWrites=true&w=majority
     ```
   - Replace `<password>` with your database user password.

6. **Use a transaction-capable database.** Checkout, cancellations and payment webhooks require MongoDB Atlas or a replica set. Allow the backend to build the unique partial index on `orders.user` and `orders.checkoutKey`. Existing orders need no backfill. Skip seeding on deployments since the demo seed deletes users and products.

7. **Release both applications together.** The storefront sends `Idempotency-Key` and the backend permits this header through CORS. A stale checkout page without the header must be refreshed. After deployment, verify the storefront build and the API preflight for `POST /api/v1/orders`. Test purchases only against an isolated database.

---

## 4. Backend Deployment on Vercel

The backend is already deployed as the Vercel project at `https://shopsphere-backend-roan.vercel.app`. Preserve its existing serverless project settings and add the following values in **Vercel → Backend Project → Settings → Environment Variables** for the Production environment (and Preview if needed).

| Variable Key | Value / Instructions |
| :--- | :--- |
| `NODE_ENV` | `production` |
| `MONGODB_URI` | MongoDB Atlas connection URI |
| `JWT_SECRET` | Strong random secret |
| `JWT_EXPIRES_IN` | `7d` |
| `RAZORPAY_KEY_ID` | Razorpay Test key ID (`rzp_test_...`) |
| `RAZORPAY_KEY_SECRET` | Razorpay Test key secret |
| `RAZORPAY_WEBHOOK_SECRET` | The exact Razorpay webhook secret |
| `CLIENT_URL` | `https://shop-sphere-beryl-tau.vercel.app` |
| `RESEND_API_KEY` | Resend sending-only API key; backend-only, never `VITE_*` |
| `EMAIL_FROM` | Initial testing: `ShopSphere <onboarding@resend.dev>` (only the Resend account owner's inbox); production: a sender at a Resend-verified domain |
| `EMAIL_REPLY_TO` | Optional reply mailbox |

Do not set `PORT` on Vercel. Never add backend secrets to the frontend Vercel project or prefix them with `VITE_`.

Verify the existing backend at:
`https://shopsphere-backend-roan.vercel.app/api/v1/health`.

---

### 4.1 Resend confirmation-email setup

1. In Resend, create a **Sending access** API key and add it only as `RESEND_API_KEY` in the backend Vercel project.
2. For a no-domain integration check, set `EMAIL_FROM` to `ShopSphere <onboarding@resend.dev>` and place an order using a ShopSphere account whose email is the Resend account owner's mailbox. The shared test sender rejects arbitrary customer recipients.
3. Before emailing customers, add a domain in Resend, publish its DNS records, wait for verification, and set `EMAIL_FROM` to an address at that verified domain.
4. An API acceptance ID and timestamp are stored on the order. They confirm that Resend accepted the request, not that an inbox received it. Add Resend delivery webhooks later if mailbox-delivery status is required.
5. Failed confirmation attempts keep the order/payment successful, wait at least one minute before another send attempt, and can be retried by its authenticated owner or an admin with `POST /api/v1/orders/:id/retry-confirmation-email`.

---

## 5. Frontend Deployment on Vercel

1. Log in to [Vercel Dashboard](https://vercel.com/).
2. Click **Add New...** &rarr; **Project**.
3. Import your GitHub repository (`shopsphere`).
4. Configure Project:
   - **Framework Preset**: `Vite`
   - **Root Directory**: Click **Edit** &rarr; Select `client`
   - **Build Command**: `npm run build`
   - **Output Directory**: `dist`
5. Open **Environment Variables** and add:

| Key | Value |
| :--- | :--- |
| `VITE_API_URL` | `https://shopsphere-backend-roan.vercel.app/api/v1` |

6. Click **Deploy**.
7. The production frontend is `https://shop-sphere-beryl-tau.vercel.app`.
8. Keep the backend `CLIENT_URL` synchronized with this frontend URL.

---

## 6. Razorpay Webhook Registration (Optional / Recommended)

To receive live asynchronous payment updates in your production backend:
1. Log in to [Razorpay Dashboard](https://dashboard.razorpay.com/) (Ensure **Test Mode** toggle is ON).
2. Go to **Settings** &rarr; **Webhooks** &rarr; **Add New Webhook**.
3. **Webhook URL**:
   `https://shopsphere-backend-roan.vercel.app/api/v1/payments/webhook`
4. **Secret**: Enter the exact string configured for `RAZORPAY_WEBHOOK_SECRET` in the backend Vercel project.
5. **Alert Email**: Enter your email address.
6. **Active Events**: Check the following:
   - `order.paid`
   - `payment.captured`
   - `payment.failed`
7. Click **Create Webhook**.

---

## 7. Post-Deployment Verification Checklist

- [ ] `GET /api/v1/health` returns status `200` with `isAtlas: true`.
- [ ] Visit the Vercel URL in browser; homepage renders cleanly with active products.
- [ ] Sign in with Demo Customer (`customer@shopsphere.dev` / `Customer@12345`).
- [ ] Add item to cart and proceed to checkout.
- [ ] Open Razorpay Test Mode checkout and complete payment with test card `4111 1111 1111 1111`.
- [ ] Verify Order confirmation updates to **PAID** with HMAC signature verification receipt.
- [ ] Sign in with Demo Admin (`admin@shopsphere.dev` / `Admin@12345`) and view the Admin Dashboard at `/admin`.
