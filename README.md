# StayScape

StayScape is an Express 5, EJS, MongoDB/Mongoose accommodation listing and booking application. The repository root is the application root; there is no separate frontend build.

## Run locally

1. Install Node.js 20.19 or newer.
2. Run `npm ci`.
3. Copy `.env.example` to `.env` and set at least `MONGOURL` and `SESSION_SECRET`.
4. Configure integrations as needed (Cloudinary for listing images, Gmail for password-reset email, Google OAuth, Stripe, and Groq).
5. Run `npm run dev`, then open `http://localhost:8080`.
6. Run `npm test` for local automated validation tests.

The app waits for its single Mongoose connection before binding to `0.0.0.0`. `/health` reports service and MongoDB readiness. Static files are served from the root `public` directory if present.

## Deploy to Render Free Web Service

Create a **Web Service** from this repository with:

- **Root Directory:** repository root (leave blank)
- **Runtime:** Node
- **Build Command:** `npm install` (or `npm ci`)
- **Start Command:** `npm start`
- **Health Check Path:** `/health`

Set `NODE_ENV=production` and configure the required environment variables in Render's Environment page. Set `BASE_URL` to the exact public service origin, such as `https://your-service.onrender.com` (no trailing slash). Configure MongoDB Atlas network access for the Render service and ensure the database user has access to the application database. Do not put credentials in the repository or commit `.env`.

For Google sign-in, set the client ID and secret, then register `https://<your-service>.onrender.com/auth/google/callback` as an authorized redirect URI and set the matching `GOOGLE_CALLBACK_URL`.

For Stripe test checkout, set a test-mode `STRIPE_SECRET_KEY` and create a Stripe webhook targeting `https://<your-service>.onrender.com/payment/webhook`. Subscribe to `checkout.session.completed`, `checkout.session.async_payment_succeeded`, and `checkout.session.expired`, then set the endpoint signing secret as `STRIPE_WEBHOOK_SECRET`. Booking confirmation is checked against Stripe's server-side session and webhook data; never use the redirect alone as proof of payment.

Cloudinary is required for persistent listing uploads; local Render filesystem storage is not used. Configure Gmail App Password credentials to enable OTP password reset and configure `GROQ_API_KEY` to enable the chatbot. Integrations without credentials stay unavailable and return an error rather than reporting false success.

Render Free services can sleep when idle and cold-start on the next request. This deployment does not promise continuous 24/7 availability. MongoDB-backed sessions survive service restarts, while MongoDB remains the source of persistent application data.

## Optional seed data

The seed script requires `MONGOURL` and a real `SEED_OWNER_ID`. It refuses to delete existing listings by default. Only pass `--replace` when you intentionally want to remove all current listings and seed the sample data:

```sh
npm run seed -- --replace
```