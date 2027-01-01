// The payment provider script receives the payment client secret, so the exact bytes
// must be pinned: an upstream change has to fail closed instead of executing here.
// When the provider publishes a new build, update the `v` query value in the URL and
// this SHA-384 digest together (digest of the decoded response body, base64).
export const PAYMENT_SDK_URL="https://payment-wrapper.liteapi.travel/dist/liteAPIPayment.js?v=a1";
export const PAYMENT_SDK_INTEGRITY="sha384-B4wU2bbxmrEV7I3xMiP0pyYSTulSYUaRj7N5W2zJc9uyfBHy+7G+SAED0LMtLJhM";
export const PAYMENT_SDK_CROSS_ORIGIN="anonymous" as const;
