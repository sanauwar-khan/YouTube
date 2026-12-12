// Daily limits are the existing product limits. Device caps are the controlled
// download policy for each tier; no monthly allowance exists in this project.
export const downloadPlans = Object.freeze({
  Free: Object.freeze({ monthly: 0, downloads: 1, devices: 1 }),
  Bronze: Object.freeze({ monthly: 99, downloads: 5, devices: 2 }),
  Silver: Object.freeze({ monthly: 199, downloads: 15, devices: 3 }),
  Gold: Object.freeze({ monthly: 399, downloads: 50, devices: 5 }),
});

export const getPlanForSubscription = (subscription) =>
  subscription && downloadPlans[subscription.plan] ? subscription.plan : 'Free';
