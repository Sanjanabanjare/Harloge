# HORLOGE — API Reference

## Overview

HORLOGE provides a REST API built with Node.js and Express to support its luxury watch storefront, customer accounts, shopping workflows, payments, and administrative operations.

The API and storefront are served from the same origin.

## Base URL

```text
http://localhost:8080/api
```

### Start the API

```bash
cd server
npm start
```

---

## Authentication

HORLOGE uses HTTP-only session cookies for authentication.

| Property | Description |
|---|---|
| Authentication | Session-based |
| Cookie | `horloge.sid` |
| Cookie Security | HTTP-only |
| Authorization | Role-based access control |
| API Testing | Postman |

Authenticated requests require a valid session cookie. State-changing requests must originate from the same application origin.

Administrative endpoints require appropriate permissions.

---

## Health & Authentication

| Method | Endpoint | Access |
|---|---|---|
| GET | `/health` | Public |
| POST | `/auth/register` | Public |
| POST | `/auth/login` | Public |
| POST | `/auth/logout` | Authenticated |
| GET | `/auth/me` | Public |
| POST | `/auth/verify/request` | Authenticated |
| POST | `/auth/verify/confirm` | Public |
| POST | `/auth/password/request` | Public |
| POST | `/auth/password/reset` | Public |
| POST | `/auth/password/change` | Authenticated |

### Endpoint Details

- `/health` — Application and database readiness.
- `/auth/register` — Customer account registration.
- `/auth/login` — Session authentication.
- `/auth/logout` — Session termination.
- `/auth/me` — Current authentication status.
- `/auth/verify/request` — Email verification request.
- `/auth/verify/confirm` — Email verification confirmation.
- `/auth/password/request` — Password recovery request.
- `/auth/password/reset` — Password reset.
- `/auth/password/change` — Password change for authenticated users.

Development environments may provide local verification links for testing. Production email delivery requires configuration.

---

## Product Catalog

| Method | Endpoint | Access |
|---|---|---|
| GET | `/shop/catalog` | Public |
| GET | `/products` | Public |
| GET | `/products/:id` | Public |
| GET | `/shop/stores` | Public |
| GET | `/shop/settings` | Public |
| GET | `/shop/price-history/:productId` | Public |

---

## Shopping Cart & Wishlist

| Method | Endpoint | Access |
|---|---|---|
| GET | `/cart` | Authenticated |
| POST | `/cart` | Authenticated |
| GET | `/wishlist` | Authenticated |
| POST | `/wishlist` | Authenticated |
| DELETE | `/wishlist` | Authenticated |
| DELETE | `/account/wishlist/:productId` | Authenticated |

---

## Customer Account

| Method | Endpoint | Access |
|---|---|---|
| PUT | `/account/profile` | Authenticated |
| GET | `/account/addresses` | Authenticated |
| POST | `/account/addresses` | Authenticated |
| DELETE | `/account/addresses` | Authenticated |
| GET | `/account/notifications` | Authenticated |
| PUT | `/account/notifications` | Authenticated |

---

## Orders & Returns

| Method | Endpoint | Access |
|---|---|---|
| POST | `/orders` | Verified customer |
| GET | `/orders/my-orders` | Authenticated |
| GET | `/account/orders` | Authenticated |
| GET | `/account/orders/:id/invoice` | Order owner |
| POST | `/account/orders/:id/cancel` | Order owner |
| POST | `/account/returns` | Authenticated |
| GET | `/account/returns` | Authenticated |

---

## Promotions & Customer Services

| Method | Endpoint | Access |
|---|---|---|
| POST | `/shop/coupons/validate` | Public |
| GET | `/shop/coupons` | Public |
| POST | `/shop/newsletter` | Public |
| POST | `/shop/notify` | Public |
| POST | `/shop/price-alert` | Public |
| POST | `/shop/contact` | Public |
| POST | `/shop/appointments` | Public |

---

## Product Reviews

| Method | Endpoint | Access |
|---|---|---|
| GET | `/shop/reviews/:productId` | Public |
| GET | `/shop/reviews/:productId/mine` | Authenticated |
| POST | `/reviews` | Authenticated |
| POST | `/shop/reviews` | Authenticated |
| DELETE | `/shop/reviews/:id` | Review owner |
| POST | `/shop/reviews/:id/vote` | Authenticated |

Review submission follows verified-purchase eligibility rules.

---

## Payment Processing

| Method | Endpoint | Access |
|---|---|---|
| POST | `/payments/create-order` | Authenticated |
| POST | `/account/orders/:id/pay` | Authenticated |
| POST | `/account/orders/:id/pay/verify` | Payment verification |
| POST | `/shop/webhooks/razorpay` | Signed webhook |

Payment gateway functionality requires the appropriate provider configuration.

Keep payment credentials and webhook secrets in private environment variables.

---

## Administration

Administrative endpoints are located under `/admin`.

### Dashboard & Management

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/admin/stats` | Dashboard statistics |
| GET | `/admin/products` | Product management |
| GET | `/admin/orders` | Order management |
| GET | `/admin/customers` | Customer management |
| GET | `/admin/categories` | Category management |
| GET | `/admin/brands` | Brand management |
| GET | `/admin/stock-movements` | Inventory tracking |
| GET | `/admin/payments` | Payment records |
| GET | `/admin/coupons` | Promotion management |
| GET | `/admin/reviews` | Review moderation |
| GET | `/admin/settings` | Store configuration |
| GET | `/admin/notify` | Notification requests |
| GET | `/admin/messages` | Customer messages |
| GET | `/admin/newsletter` | Newsletter subscribers |
| GET | `/admin/reports` | Business reports |
| GET | `/admin/audit` | Administrative audit records |
| GET | `/admin/outbox` | Outgoing email records |
| GET | `/admin/appointments` | Appointment management |
| GET | `/admin/returns` | Return management |

Access depends on the authenticated user's role and route permissions.

---

## Security

The API includes security controls for

- HTTP-only session cookies
- Role-based authorization
- Request validation
- Same-origin protection for state-changing requests
- Authentication rate limiting
- Resource ownership verification
- Password hashing
- Payment webhook signature verification

Never publish session cookies, passwords, API keys, or payment secrets.

---

## Postman Testing

The project includes a Postman collection located at

```text
postman/HORLOGE.postman_collection.json
```

### Quick Start

1. Start the backend server.
2. Import the collection into Postman.
3. Set the base URL to `http://localhost:8080/api`.
4. Authenticate through `/auth/login`.
5. Test protected endpoints using the session cookie.

---

## Configuration

External integrations are configured through environment variables.

Use `server/.env.example` as the configuration template.

Keep your actual `server/.env` file private.

---

## Related Documentation

- [Project README](README.md)
- [Deployment Guide](DEPLOYMENT.md)
- [Security Policy](SECURITY.md)

---

**HORLOGE — Beyond Time**
