// Define plan configurations
// These limits represent the maximum number of requests a tenant can make
// within the specified daily or monthly rolling windows.

export const plans = {
    free: {
        limits: {
            create_post: { daily: 10, monthly: 100 },
            send_email: { daily: 5, monthly: 50 },
            api_call: { daily: 1000, monthly: 10000 },
            // Any other action
            default: { daily: 100, monthly: 3000 },
        },
    },
    pro: {
        limits: {
            create_post: { daily: 1000, monthly: 30000 },
            send_email: { daily: 500, monthly: 15000 },
            api_call: { daily: 100000, monthly: 3000000 },
            // Any other action
            default: { daily: 5000, monthly: 150000 },
        },
    },
};

export function getPlanLimits(planId, action) {
    const plan = plans[planId] || plans['free'];
    return plan.limits[action] || plan.limits['default'];
}
