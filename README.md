# Wellness tracker

Offline web app for weight goals, calories, workouts and reminders. Everything you log stays on your phone.

For each release, change `VERSION` in `sw.js`, or phones keep the old version.

`sender/` and `wrangler.jsonc` are the small Cloudflare service that wakes the phones at reminder time. It holds only push addresses and time zones.
