// Coalesce simultaneous public reads. Store no cached value or failed result:
// later calls must see the latest catalogue, and failures must be retryable.
export function singleFlight(load) {
  let pending;
  return function read() {
    if (pending) return pending;
    const request = Promise.resolve().then(load);
    pending = request;
    const clear = () => { if (pending === request) pending = undefined; };
    request.then(clear, clear);
    return request;
  };
}
