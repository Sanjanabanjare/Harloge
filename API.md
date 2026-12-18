# HORLOGE API reference

The API is served by the Express app in `server/` on the same origin as the storefront. Start it with `cd server && npm start`; the default base URL is `http://localhost:8080/api`.

Authentication uses the `horloge.sid` HTTP-only session cookie. Postman keeps this cookie in its cookie jar after `/auth/login`; there is no JWT bearer-token flow. Mutating requests must use the same origin. Admin endpoints require an admin or manager session as enforced by the route.

## Health and authentication

| Method | Path | Access |
| --- | --- | --- |
| GET | `/health` | Public; database readiness |
| POST | `/auth/register` | Public |
| POST | `/auth/login` | Public; creates session |
| POST | `/auth/logout` | Session |
| GET | `/auth/me` | Public; returns current user or `null` |
| POST | `/auth/verify/request` | Signed in |
| POST | `/auth/verify/confirm` | Public; consumes `{ token }` |
| POST | `/auth/password/request` | Public; `{ email }` |
| POST | `/auth/password/reset` | Public; `{ token, password }` |
| POST | `/auth/password/change` | Signed in; `{ currentPassword, newPassword }` |

In development, registration and password request responses expose a development link for local testing. Email delivery must be configured separately for production.

## Storefront and account

| Method | Path | Access |
| --- | --- | --- |
| GET | `/shop/catalog` | Public |
| GET | `/products`, `/products/:id` | Public aliases |
| GET/POST | `/cart` | Signed in; JSON cart items |
| GET/POST/DELETE | `/wishlist` and `/account/wishlist/:productId` | Signed in |
| POST | `/orders` | Verified customer; redirects internally to account order handler |
| GET | `/orders/my-orders`, `/account/orders` | Signed in |
| GET | `/account/orders/:id/invoice` | Order owner |
| POST | `/account/orders/:id/cancel` | Order owner |
| POST/GET | `/account/returns` | Signed in |
| GET/PUT | `/account/notifications` | Signed in |
| GET/POST/DELETE | `/account/addresses` | Signed in |
| PUT | `/account/profile` | Signed in |

Other public shop routes include `POST /shop/coupons/validate`, `GET /shop/coupons`, `POST /shop/newsletter`, `POST /shop/notify`, `POST /shop/price-alert`, `POST /shop/contact`, `POST /shop/appointments`, `GET /shop/stores`, `GET /shop/price-history/:productId`, and `GET /shop/settings`.

## Reviews and payments

| Method | Path | Access |
| --- | --- | --- |
| GET | `/shop/reviews/:productId` | Public |
| GET | `/shop/reviews/:productId/mine` | Signed in |
| POST | `/reviews` or `/shop/reviews` | Signed in; verified-purchase rules apply |
| DELETE | `/shop/reviews/:id` | Review owner |
| POST | `/shop/reviews/:id/vote` | Signed in |
| POST | `/payments/create-order` or `/account/orders/:id/pay` | Signed in; needs gateway configuration |
| POST | `/account/orders/:id/pay/verify` | Payment verification |
| POST | `/shop/webhooks/razorpay` | Razorpay webhook signature |

## Administration

Admin routes are under `/admin`. The current route set includes `GET /stats`, `/products`, `/orders`, `/customers`, `/categories`, `/brands`, `/stock-movements`, `/payments`, `/coupons`, `/reviews`, `/settings`, `/notify`, `/messages`, `/newsletter`, `/reports`, `/audit`, `/outbox`, `/appointments`, and `/returns`.

Mutations include `PUT /products/:id`, `PUT /orders/:id/status`, `PUT /orders/:id/tracking`, category and brand `POST`/`PUT`/`DELETE`, `POST`/`DELETE /coupons`, `PUT`/`DELETE /reviews/:id`, `PUT /settings`, `POST /upload`, `PUT /users/:id/role`, and `PUT /appointments/:id` or `/returns/:id`. The REST aliases `/products` support public reads and admin create/update/archive operations.

For request shapes and validation constraints, see `server/src/validate.js` and the handlers in `server/src/routes/`.
