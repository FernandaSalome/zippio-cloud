/**
 * Seed de datos iniciales de Zippio.
 * Ejecutar: npm run db:seed   (o npx prisma db seed)
 *
 * Usuarios de prueba (password: Zippio123!):
 *   admin@zippio.app      → ADMIN
 *   cliente@zippio.app    → CLIENT
 *   restaurante@zippio.app→ MERCHANT (comercio "Burger Central")
 *   repartidor@zippio.app → COURIER
 */
import { PrismaClient, Role, VehicleType } from '@prisma/client';
import * as bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

const PASSWORD = 'Zippio123!';

// Coordenadas de ejemplo (Bogotá) — cámbialas por tu ciudad
const CITY = { city: 'Bogotá', lat: 4.7106, lng: -74.0721 };

async function main() {
  console.log('🌱 Sembrando datos de Zippio...');

  const passwordHash = await bcrypt.hash(PASSWORD, 10);

  // ---------- Usuarios ----------
  const admin = await prisma.user.upsert({
    where: { email: 'admin@zippio.app' },
    update: {},
    create: {
      email: 'admin@zippio.app',
      fullName: 'Admin Zippio',
      passwordHash,
      role: Role.ADMIN,
    },
  });

  const client = await prisma.user.upsert({
    where: { email: 'cliente@zippio.app' },
    update: {},
    create: {
      email: 'cliente@zippio.app',
      fullName: 'Carla Cliente',
      passwordHash,
      role: Role.CLIENT,
      phone: '+57 300 000 0001',
    },
  });

  const merchant = await prisma.user.upsert({
    where: { email: 'restaurante@zippio.app' },
    update: {},
    create: {
      email: 'restaurante@zippio.app',
      fullName: 'Roberto Restaurante',
      passwordHash,
      role: Role.MERCHANT,
      phone: '+57 300 000 0002',
    },
  });

  const courierUser = await prisma.user.upsert({
    where: { email: 'repartidor@zippio.app' },
    update: {},
    create: {
      email: 'repartidor@zippio.app',
      fullName: 'Diego Repartidor',
      passwordHash,
      role: Role.COURIER,
      phone: '+57 300 000 0003',
    },
  });

  // ---------- Dirección del cliente ----------
  const addressCount = await prisma.address.count({ where: { userId: client.id } });
  if (addressCount === 0) {
    await prisma.address.create({
      data: {
        userId: client.id,
        label: 'Casa',
        line1: 'Cra 7 # 40 - 15',
        city: CITY.city,
        lat: 4.6551, // ~6 km del restaurante
        lng: -74.0576,
        isDefault: true,
      },
    });
  }

  // ---------- Repartidor ----------
  await prisma.courier.upsert({
    where: { userId: courierUser.id },
    update: {},
    create: {
      userId: courierUser.id,
      vehicleType: VehicleType.MOTO,
      plate: 'ZIP-001',
      currentLat: CITY.lat,
      currentLng: CITY.lng,
      lastLocationAt: new Date(),
      isOnline: true,
      isAvailable: true,
    },
  });

  // ---------- Comercio + menú ----------
  const restaurant = await prisma.restaurant.upsert({
    where: { slug: 'burger-central' },
    update: {},
    create: {
      ownerId: merchant.id,
      name: 'Burger Central',
      slug: 'burger-central',
      description: 'Hamburguesas artesanales, papas caseras y malteadas.',
      category: 'Hamburguesas',
      address: 'Cra 11 # 93 - 45',
      city: CITY.city,
      lat: CITY.lat,
      lng: CITY.lng,
      phone: '+57 601 555 0101',
      isOpen: true,
      autoAccept: true,
      minOrder: 10,
      deliveryFee: 1.5,
      prepTimeMin: 18,
    },
  });

  const existingProducts = await prisma.product.count({
    where: { restaurantId: restaurant.id },
  });

  if (existingProducts === 0) {
    const burgers = await prisma.category.create({
      data: { restaurantId: restaurant.id, name: 'Hamburguesas', sortOrder: 1 },
    });
    const sides = await prisma.category.create({
      data: { restaurantId: restaurant.id, name: 'Acompañamientos', sortOrder: 2 },
    });
    const drinks = await prisma.category.create({
      data: { restaurantId: restaurant.id, name: 'Bebidas', sortOrder: 3 },
    });

    const products: Array<{
      categoryId: string;
      name: string;
      description: string;
      price: number;
      stock: number;
      stockControl: boolean;
      sortOrder: number;
    }> = [
      { categoryId: burgers.id, name: 'Clásica', description: 'Carne 180g, lechuga, tomate, salsa de la casa', price: 8.9, stock: 50, stockControl: false, sortOrder: 1 },
      { categoryId: burgers.id, name: 'Doble Cheddar', description: 'Doble carne, doble cheddar, cebolla caramelizada', price: 12.5, stock: 30, stockControl: false, sortOrder: 2 },
      { categoryId: burgers.id, name: 'Crispy Pollo', description: 'Pollo crujiente, pepinillos, mayo chipotle', price: 10.2, stock: 25, stockControl: false, sortOrder: 3 },
      { categoryId: sides.id, name: 'Papas rústicas', description: 'Con alioli de ajo', price: 4.5, stock: 100, stockControl: true, sortOrder: 1 },
      { categoryId: sides.id, name: 'Aros de cebolla', description: '6 unidades', price: 3.9, stock: 8, stockControl: true, sortOrder: 2 },
      { categoryId: drinks.id, name: 'Limonada de panela', description: '500ml', price: 3.0, stock: 60, stockControl: false, sortOrder: 1 },
      { categoryId: drinks.id, name: 'Milkshake de fresa', description: '400ml', price: 5.5, stock: 4, stockControl: true, sortOrder: 2 },
    ];

    await prisma.product.createMany({
      data: products.map((p) => ({ ...p, restaurantId: restaurant.id })),
    });
  }

  // ---------- Contador de códigos ----------
  await prisma.sequence.upsert({
    where: { key: 'order' },
    update: {},
    create: { key: 'order', value: 0 },
  });

  console.log('✅ Seed completado.');
  console.log('   Comercio:  Burger Central (slug: burger-central)');
  console.log('   Logins:    admin@zippio.app | cliente@zippio.app |');
  console.log('              restaurante@zippio.app | repartidor@zippio.app');
  console.log(`   Password:  ${PASSWORD}`);
  console.log(`   Admin id:  ${admin.id}`);
}

main()
  .catch((err) => {
    console.error('❌ Error en el seed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
