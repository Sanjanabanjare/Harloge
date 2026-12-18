
# HORLOGE — Beyond Time

### A Full-Stack Luxury Watch E-Commerce Platform

HORLOGE is an immersive luxury watch e-commerce platform engineered to deliver a premium digital shopping experience through cinematic interfaces, procedural 3D visualization, intelligent product discovery, secure commerce workflows, and comprehensive administrative management.

Built with a modular frontend architecture and a Node.js-powered backend, the platform combines interactive product experiences with persistent data management, transactional business logic, application security, and production-oriented infrastructure.

<p align="center">
  <img src="https://img.shields.io/badge/Frontend-HTML5%20%7C%20CSS3%20%7C%20JavaScript-black?style=for-the-badge" />
  <img src="https://img.shields.io/badge/Backend-Node.js%20%7C%20Express-339933?style=for-the-badge" />
  <img src="https://img.shields.io/badge/Database-SQLite-003B57?style=for-the-badge" />
  <img src="https://img.shields.io/badge/3D%20Engine-Three.js-black?style=for-the-badge" />
</p>

---

## Overview

HORLOGE goes beyond conventional e-commerce functionality by integrating immersive product visualization with a complete commerce management ecosystem.

The platform features a procedural 3D watch engine, dynamic product catalogues, personalized product recommendations, persistent shopping carts, secure customer accounts, multi-step checkout, order lifecycle management, and an analytics-driven administration dashboard.

Its architecture emphasizes:

- Modular and maintainable application architecture.
- Server-side business logic and transactional integrity.
- Secure authentication and authorization.
- Persistent relational data management.
- Interactive and responsive user experiences.
- Performance optimization and application reliability.
- Production-oriented deployment and operational practices.

## Technology Stack

| Category | Technologies |
|---|---|
| Frontend | HTML5, CSS3, JavaScript |
| 3D Visualization | Three.js, WebGL, Canvas API |
| Backend | Node.js, Express.js |
| Database | SQLite, SQL, WAL Mode |
| Authentication | Express Sessions, bcrypt, HTTP-only Cookies |
| Security | Helmet, CSP, CSRF Protection, Zod, Rate Limiting |
| API Architecture | RESTful APIs, JSON |
| Testing | API Integration Testing, Frontend–Backend Testing |
| DevOps | GitHub Actions, Nginx, Systemd |
| External Resources | Unsplash, Google Fonts, Three.js CDN |

---

## Key Features

### 1. Immersive 3D Experience
- Procedurally generated luxury watch using Three.js without external 3D model dependencies.
- Interactive 3D product viewer with component-level exploration.
- Cinematic homepage featuring an animated 3D hero experience.
- Interactive exploded-view visualization covering ten individual watch components.
- Scroll-synchronized 48-frame animation sequence rendered through Canvas.
- Optimized frame preloading and requestAnimationFrame-based rendering.
- WebGL fallback support and reduced-motion accessibility.

### 2. Advanced Product Discovery
- Dynamic product catalogue with search, filtering, and sorting.
- Multiple sorting strategies, including price, popularity, ratings, and newest arrivals.
- Infinite scrolling with a Load More fallback.
- Product comparison supporting up to three products simultaneously.
- Interactive Watch Finder quiz with weighted product recommendation scoring.
- Recently viewed and frequently bought-together products.
- Product variants, wrist-fit guidance, and strap compatibility.
- Responsive product galleries with image zoom and 3D viewing modes.

### 3. Complete E-Commerce Functionality
- Persistent shopping cart and wishlist management.
- Inventory-aware cart operations and stock validation.
- Save-for-later functionality.
- Coupon codes and promotional campaigns.
- Multi-step checkout with input validation.
- Multiple payment methods: UPI, cards, EMI, net banking, wallets, and Cash on Delivery.
- Gift wrapping and personalized gift messages.
- Delivery PIN estimation and express delivery.
- Order creation, order history, and cancellation workflows.
- Returns, refunds, shipment tracking, and invoice generation.
- Back-in-stock notification requests.

### 4. Backend & Database Engineering
- RESTful API architecture using Node.js and Express.js.
- Modular route and controller organization.
- Relational SQLite database with persistent application data.
- Database schema initialization and automated seeding.
- Persistent session management with rolling session expiration.
- Server-side product pricing and inventory validation.
- Transactional order processing and stock management.
- Idempotent checkout operations to prevent duplicate orders.
- Centralized API client and frontend–backend state synchronization.
- Database backup and integrity verification workflows.

### 5. Authentication & Application Security
- Secure user registration and login.
- bcrypt password hashing.
- Email verification and password-reset workflows.
- HTTP-only session cookies.
- Session regeneration to prevent session fixation.
- CSRF protection for API mutations.
- Helmet security headers and Content Security Policy.
- Zod-based request validation.
- Authentication rate limiting.
- Role-Based Access Control with Admin and Manager permissions.
- HMAC-SHA256 webhook signature verification architecture.
- Structured request logging and audit trails.

### 6. Administrative Dashboard
- Centralized dashboard for business operations.
- Product creation, editing, deletion, and image uploads.
- Inventory management and low-stock monitoring.
- Order management and status updates.
- Customer management and lifetime spending information.
- Coupon creation and management.
- Customer review moderation.
- Return and refund management.
- Shipment and tracking information management.
- Revenue analytics and order performance reports.
- Revenue trends, average order value, and top-selling products.
- CSV report exports.
- Administrative audit logs.
- Configurable store settings and promotional announcements.

### 7. Advanced Shopping & Personalization
- Intelligent Watch Finder recommendation engine.
- Product comparison with specification-level difference highlighting.
- Frequently Bought Together recommendations based on actual order data.
- Personalized wishlist and recently viewed products.
- Interactive size and fit guide.
- Buying and watch-care guides.
- Signature gift-wrapping experience.
- Customer reviews with verified-purchase eligibility and helpful votes.
- Customer notification center.
- One-click product reordering.

---

## System Architecture

```text
                    HORLOGE PLATFORM
                           |
             +-------------+-------------+
             |                           |
        FRONTEND LAYER              BACKEND LAYER
             |                           |
     HTML / CSS / JavaScript        Node.js / Express
             |                           |
     +-------+--------+           +------+-------+
     |       |        |           |      |       |
  Store   3D Engine  UI/API      Auth   Shop    Admin
     |       |        |           |      |       |
     +-------+--------+           +------+-------+
             |                           |
             +------------+--------------+
                          |
                    SQLITE DATABASE
                          |
             +------------+-------------+
             |            |             |
          Customers    Products       Orders
             |            |             |
          Sessions     Inventory     Payments
             |            |             |
          Wishlists     Reviews      Shipments
```

## Project Structure

```text
HORLOGE/
│
├── index.html
├── watches.html
├── product.html
├── collections.html
├── collection.html
├── story.html
├── craft.html
├── contact.html
├── faq.html
├── wishlist.html
├── cart.html
├── checkout.html
├── account.html
├── admin.html
├── compare.html
├── quiz.html
├── invoice.html
│
├── assets/
│   ├── css/
│   │   └── main.css
│   │
│   ├── js/
│   │   ├── data.js
│   │   ├── core.js
│   │   ├── pages.js
│   │   ├── watch3d.js
│   │   └── frame-sequence.js
│   │
│   └── frames/
│       └── explode/
│
├── server/
│   ├── src/
│   │   ├── index.js
│   │   ├── db.js
│   │   ├── catalog.js
│   │   └── routes/
│   │       ├── auth.js
│   │       ├── account.js
│   │       ├── shop.js
│   │       └── admin.js
│   │
│   ├── scripts/
│   ├── data/
│   ├── .env.example
│   └── package.json
│
├── postman/
│   └── HORLOGE.postman_collection.json
│
├── API.md
├── SECURITY.md
├── DEPLOYMENT.md
├── AUDIT_REPORT.md
└── README.md
```

---

## Getting Started

### Prerequisites

Ensure the following tools are installed:

- Node.js 22.13 or later with built-in SQLite support.
- npm (Node Package Manager).
- Git.
- A modern web browser.

### Installation

**1. Clone the repository**

```bash
git clone YOUR_REPOSITORY_URL
cd horloge
```

**2. Navigate to the backend**

```bash
cd server
```

**3. Install dependencies**

```bash
npm install
```

**4. Start the application**

```bash
npm start
```

**5. Open the application**

```text
http://localhost:8080/index.html
```

The Express server handles both static frontend delivery and backend API requests through a unified origin.

### Frontend-Only Mode

To run the standalone frontend demonstration:

```bash
cd horloge
python3 -m http.server 8080
```

Open:

```text
http://localhost:8080/index.html
```

The frontend automatically detects backend availability and supports localStorage-based demonstration mode when the backend is unavailable.

---

## Demo Access

### Admin Dashboard

```text
Email: admin@horloge.in
Password: horloge123
```

The default administrator account is seeded during the initial database setup. Credentials can be overridden using environment variables.

### Customer Account

Register through the account page to create a customer account.

### Demo Discount Codes

| Coupon Code | Offer |
|---|---|
| HORLOGE10 | Percentage discount |
| ATELIER5 | Percentage discount |
| GOLD25000 | Flat-value discount |

*Actual discount calculations and eligibility are validated by the backend.*

---

## API & Backend Documentation

The application exposes RESTful API endpoints for:

| Module | Responsibilities |
|---|---|
| Authentication | Registration, login, logout, verification, password recovery |
| Account | Profile, addresses, orders, wishlist, notifications |
| Shop | Products, cart, coupons, checkout, reviews, returns |
| Administration | Products, inventory, orders, customers, reports, settings |
| Webhooks | Payment reconciliation and signature verification |

Additional documentation:

- `API.md` — API endpoints, authentication, and request examples.
- `SECURITY.md` — Security architecture and implementation considerations.
- `DEPLOYMENT.md` — Deployment, HTTPS, Nginx, Systemd, and backups.
- `AUDIT_REPORT.md` — Project audit findings and validation notes.

---

## Testing & Quality Assurance

The project includes automated validation across frontend, backend, and integration workflows.

| Test Area | Validation |
|---|---|
| JavaScript | Syntax validation across frontend and backend modules |
| API | 47 assertions covering authentication, authorization, checkout, and administration |
| Integration | 11 assertions covering frontend–backend synchronization |
| Standalone Mode | localStorage fallback and storefront functionality |
| Security | CSRF, session handling, rate limiting, and access restrictions |
| Deployment | HTTP routes, security headers, graceful shutdown, and database backups |

The documented pre-delivery test suites passed before the subsequent project merge. Refer to `AUDIT_REPORT.md` for the latest validation status.

---

## Production Readiness

HORLOGE includes a production-oriented engineering foundation. However, certain integrations require additional configuration before commercial deployment.

| Component | Current Status |
|---|---|
| Storefront & Product Catalogue | Implemented |
| Backend REST APIs | Implemented |
| Database Persistence | Implemented |
| Authentication & Authorization | Implemented |
| Admin Dashboard | Implemented |
| Order & Inventory Management | Implemented |
| Payment Processing | Test Mode |
| Email Delivery | Development Outbox |
| Payment Webhooks | Requires Production Configuration |
| Database Scaling | PostgreSQL Migration Path Documented |
| Production Deployment | Infrastructure Documentation Available |

Before deployment, configure production secrets, HTTPS, transactional email, live payment gateway credentials, verified webhooks, business information, legal policies, and database backups.

---

## Engineering Highlights

- **Procedural 3D Engineering:** Created an interactive 3D watch visualization system using Three.js and procedural geometry.
- **Backend Architecture:** Developed a modular REST API with centralized business logic and persistent relational storage.
- **Transactional Integrity:** Implemented server-side pricing, stock validation, and idempotent order processing.
- **Application Security:** Integrated authentication controls, CSRF protection, security headers, request validation, and rate limiting.
- **Frontend Performance:** Implemented asynchronous frame loading, lazy-loaded images, responsive image sources, and optimized rendering.
- **Business Intelligence:** Built administrative analytics, revenue reporting, and operational dashboards.
- **Quality Assurance:** Developed automated API and integration tests covering critical commerce workflows.
- **DevOps Foundation:** Integrated CI workflows, deployment documentation, structured logging, and database backup automation.

---

## Design Philosophy

HORLOGE follows a dark-luxury visual identity inspired by premium watchmaking and contemporary editorial design.

The interface emphasizes:

- Cinematic visual storytelling.
- Refined typography and restrained color palettes.
- High-quality product presentation.
- Interactive 3D experiences.
- Minimal, intuitive navigation.
- Responsive and accessible interactions.

---

## Future Enhancements

Potential areas for further development include:

- Live Razorpay payment integration.
- Transactional email integration using Resend or AWS SES.
- PostgreSQL migration for horizontally scalable deployments.
- Advanced product recommendation models.
- Automated end-to-end browser testing.
- Application performance monitoring and centralized observability.
- Cloud-based product image management.
- Containerized deployment using Docker.

---

## License

Specify the appropriate license before distributing or deploying this project. Ensure all third-party assets, images, and dependencies comply with their respective licenses.

---

<p align="center">
  <strong>HORLOGE — Beyond Time</strong>
  <br/>
  Engineering an immersive digital experience for luxury watchmaking.
</p>
