// Only load the official hosted SDK when a customer opens a payment.
// One in-flight script per page; a failed/timeout load is retryable.
export const RAZORPAY_SDK_URL = 'https://checkout.razorpay.com/v1/checkout.js';

export function createRazorpayLoader({ document, getConstructor, timeoutMs = 12000 }) {
  let pending;
  return function load() {
    if (typeof getConstructor() === 'function') return Promise.resolve(getConstructor());
    if (pending) return pending;
    let script, timer;
    const request = new Promise((resolve, reject) => {
      script = document.createElement('script');
      script.src = RAZORPAY_SDK_URL;
      script.async = true;
      const complete = (error) => {
        clearTimeout(timer);
        script.onload = null;
        script.onerror = null;
        const Gateway = getConstructor();
        if (!error && typeof Gateway === 'function') resolve(Gateway);
        else {
          script.remove();
          reject(new Error(error || 'Razorpay Checkout did not initialize. Please retry.'));
        }
      };
      script.onload = () => complete();
      script.onerror = () => complete('Could not load Razorpay Checkout. Check your connection and retry.');
      timer = setTimeout(() => complete('Razorpay Checkout took too long to load. Please retry.'), timeoutMs);
      try { document.head.appendChild(script); }
      catch { complete('Could not load Razorpay Checkout. Please retry.'); }
    });
    pending = request;
    const clear = () => { if (pending === request) pending = undefined; };
    request.then(clear, clear);
    return request;
  };
}

let browserLoader;
export function loadRazorpay() {
  if (!browserLoader) browserLoader = createRazorpayLoader({
    document: window.document,
    getConstructor: () => window.Razorpay,
  });
  return browserLoader();
}
