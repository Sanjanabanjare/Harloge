### Advanced Shopping & Personalization

- Frequently Bought Together recommendations based on order history.
- Personalized wishlists and recently viewed products.
- Interactive watch size and fit guide.
- Watch-buying and care guides.
- Signature gift-wrapping experience.
- Verified-purchase reviews with helpfulness voting.
- Customer notification center.
- One-click product reordering.

---

## System Architecture

```text
                     HORLOGE PLATFORM
                            |
           +----------------+----------------+
           |                                 |
      FRONTEND LAYER                    BACKEND LAYER
   HTML / CSS / JavaScript              Node.js / Express
           |                                 |
   +-------+--------+               +--------+--------+
   |       |        |               |        |        |
 Store  3D Engine  UI/API          Auth      Shop     Admin
   |       |        |               |        |        |
   +-------+--------+               +--------+--------+
           |                                 |
           +----------------+----------------+
                            |
                      SQLITE DATABASE
                            |
           +----------------+----------------+
           |                |                |
       Customers         Products          Orders
       Sessions          Inventory         Payments
       Wishlists         Reviews           Shipments
```

---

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
│   ├── .env.example
│   ├── package.json
│   └── package-lock.json
│
├── postman/
│   └── HORLOGE.postman_collection.json
│
├── API.md
├── SECURITY.md
├── DEPLOYMENT.md
├── .gitignore
└── README.md
```

---

## Project Overview

HORLOGE combines an immersive luxury watch storefront with a modular
backend, interactive 3D visualization, personalized shopping features,
and administrative management tools.

The application uses HTML, CSS, JavaScript, Three.js, Node.js, Express,
and SQLite.
