INSERT INTO categories (name, slug, icon, description, sort_order, is_active) VALUES
('Fruits', 'fruits', '🍎', 'Fresh seasonal fruits', 1, TRUE),
('Vegetables', 'vegetables', '🥦', 'Farm green produce', 2, TRUE),
('Dairy & Eggs', 'dairy', '🥛', 'Daily dairy essentials', 3, TRUE),
('Bakery', 'bakery', '🥖', 'Freshly baked items', 4, TRUE),
('Snacks', 'snacks', '🥜', 'Roasted & healthy snacks', 5, TRUE),
('Beverages', 'beverages', '🧃', 'Juices & drinks', 6, TRUE)
ON CONFLICT (slug) DO UPDATE SET
  icon = EXCLUDED.icon,
  description = EXCLUDED.description,
  sort_order = EXCLUDED.sort_order;

INSERT INTO products (category_id, name, description, price, unit, image_url, stock)
SELECT c.id, p.name, p.description, p.price, p.unit, p.image_url, p.stock
FROM (VALUES
 ('fruits','Fresh Red Apples','Crisp and naturally sweet apples',160.00,'1 kg','https://images.unsplash.com/photo-1560806887-1e4cd0b6cbd6?w=700',40),
 ('fruits','Sweet Bananas','Fresh ripe bananas',60.00,'1 dozen','https://images.unsplash.com/photo-1571771894821-ce9b6c11b08e?w=700',50),
 ('fruits','Fresh Oranges','Juicy seasonal oranges',90.00,'1 kg','https://images.unsplash.com/photo-1547514701-42782101795e?w=700',35),
 ('vegetables','Fresh Broccoli','Green broccoli florets',80.00,'500 g','https://images.unsplash.com/photo-1459411621453-7b03977f4bfc?w=700',25),
 ('vegetables','Red Tomatoes','Ripe farm tomatoes',40.00,'1 kg','https://images.unsplash.com/photo-1546094096-0df4bcaaa337?w=700',60),
 ('vegetables','Fresh Carrots','Crunchy orange carrots',55.00,'1 kg','https://images.unsplash.com/photo-1445282768818-728615cc910a?w=700',45),
 ('dairy','Fresh Milk','Pasteurised toned milk',32.00,'500 ml','https://images.unsplash.com/photo-1563636619-e9143da7973b?w=700',30),
 ('dairy','Farm Eggs','White shell farm eggs',90.00,'6 pieces','https://images.unsplash.com/photo-1506976785307-8732e854ad03?w=700',25),
 ('bakery','Whole Wheat Bread','Soft whole wheat loaf',45.00,'1 pack','https://images.unsplash.com/photo-1509440159596-0249088772ff?w=700',20),
 ('snacks','Mixed Nuts','Roasted mixed nuts',180.00,'200 g','https://images.unsplash.com/photo-1508061253366-f7da158b6d46?w=700',18),
 ('beverages','Fresh Orange Juice','Chilled orange juice',75.00,'1 litre','https://images.unsplash.com/photo-1600271886742-f049cd451bba?w=700',20)
) AS p(slug,name,description,price,unit,image_url,stock)
JOIN categories c ON c.slug = p.slug
WHERE NOT EXISTS (SELECT 1 FROM products x WHERE x.name = p.name);

INSERT INTO store_settings (key, value) VALUES
('announcement_text', 'Free delivery on orders above ₹500'),
('delivery_fee', '40'),
('free_delivery_threshold', '500'),
('store_open', 'true'),
('default_eta', '30–45 mins')
ON CONFLICT (key) DO NOTHING;
