# Database model

The server uses SQLite (`node:sqlite`). Schema creation and additive migrations
live in `src/db.js`; the database is created on first server start. Product and
order monetary values use integer rupees, matching the existing storefront.

## Normalized commerce tables

- **Access:** `users`, `roles`, `user_roles`, `addresses`
- **Catalog:** `brands`, `categories`, `products`, `product_variants`,
  `product_images`, `product_specifications`
- **Stock:** `warehouses`, `inventory`, `stock_movements`, `price_history`
- **Shopping:** `carts`, `cart_items`, `wishlists`, `wishlist_items`, `coupons`,
  `coupon_usages`
- **Fulfillment:** `orders`, `order_items`, `payments`, `shipments`, `returns`,
  `refunds`
- **Engagement and operations:** `reviews`, `notifications`, `audit_logs`,
  `appointments`

This schema is additive for compatibility with existing installations. The
current storefront still reads its product catalog from `src/catalog.js` and
`product_overrides`; existing account/order endpoints retain their current
columns. Shared tables expose the requested normalized names as additional
columns: for example, `addresses.address`/`pincode` mirror `addr`/`pin`, and
`orders.order_number`/`total` mirror the existing order ID and `grand` total.
Orders also store the selected EMI term and illustrative monthly/total repayment
in `emi_months`, `emi_monthly`, and `emi_total` when `pay='emi'`.
New catalog and fulfillment tables are available for future endpoint adoption;
the migration does not synthesize product variants or historical order items.
The legacy catalog also records price changes in `catalog_price_history` so its
product detail chart can work before catalog items are migrated to variants.
