// Keep jsdom events and timers real, capturing only the external navigation
// boundary. A Checkout handoff must never open an external browser in tests.
module.exports = function checkoutWindow(window, redirects) {
    const location = { origin: window.location.origin, assign: url => redirects.push(url) };
    return new Proxy({}, {
        get(_target, name) {
            if (name === 'location') return location;
            if (name === 'open') throw new Error('Checkout must use the same tab');
            const value = window[name];
            return typeof value === 'function' ? value.bind(window) : value;
        },
    });
};
