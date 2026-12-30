/** Tipos espejo de las respuestas de la API Zippio. */

export type Role = "CLIENT" | "COURIER" | "MERCHANT" | "ADMIN";

export interface SessionUser {
  id: string;
  fullName: string;
  email: string;
  role: Role;
  phone?: string | null;
}

export interface Tokens {
  accessToken: string;
  refreshToken: string;
}

export interface LoginResponse extends Tokens {
  user: SessionUser;
}

export type OrderStatus =
  | "PENDING"
  | "CONFIRMED"
  | "READY"
  | "ASSIGNED"
  | "PICKED_UP"
  | "ON_THE_WAY"
  | "DELIVERED"
  | "CANCELLED";

export type PaymentStatus = "PENDING" | "PAID" | "REFUNDED";
export type PaymentMethod = "CARD" | "CASH" | "WALLET";

export interface OrderItem {
  id: string;
  productId?: string | null;
  nameSnapshot: string;
  priceSnapshot: number;
  quantity: number;
  subtotal: number;
  notes?: string | null;
}

export interface OrderEvent {
  id: string;
  status: OrderStatus;
  actorRole?: string | null;
  note?: string | null;
  createdAt: string;
}

export interface Order {
  id: string;
  code: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  paymentMethod: PaymentMethod;
  subtotal: number;
  deliveryFee: number;
  serviceFee: number;
  total: number;
  note?: string | null;
  createdAt: string;
  updatedAt: string;
  items: OrderItem[];
  events: OrderEvent[];
  address?: { id: string; label?: string; line1?: string; city?: string } | null;
  client?: { id: string; fullName: string; phone?: string | null } | null;
  courier?: {
    id: string;
    vehicleType?: string;
    plate?: string | null;
    user?: { id: string; fullName: string; phone?: string | null };
  } | null;
  restaurant: { id: string; name: string; slug?: string };
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  pages: number;
}

export interface Category {
  id: string;
  restaurantId: string;
  name: string;
  sortOrder: number;
}

export interface Product {
  id: string;
  restaurantId: string;
  categoryId?: string | null;
  name: string;
  description?: string | null;
  imageUrl?: string | null;
  price: number;
  stock: number;
  stockControl: boolean;
  isAvailable: boolean;
  preparationTime?: number | null;
  sortOrder: number;
  category?: { id: string; name: string } | null;
  restaurant?: { id: string; name: string; slug: string };
}

export interface Restaurant {
  id: string;
  ownerId: string;
  name: string;
  slug: string;
  description?: string | null;
  category: string;
  logoUrl?: string | null;
  coverUrl?: string | null;
  address: string;
  city: string;
  lat: number;
  lng: number;
  phone?: string | null;
  ratingAvg: number;
  ratingCount: number;
  isOpen: boolean;
  autoAccept: boolean;
  minOrder: number;
  deliveryFee: number;
  prepTimeMin: number;
  status: string;
  _count?: { products: number; orders: number };
}

export interface Review {
  id: string;
  orderId: string;
  foodStars: number;
  deliveryStars?: number | null;
  comment?: string | null;
  author: string;
  createdAt: string;
}

export interface Stats {
  scope: "ALL" | "MINE";
  totals: {
    orders: number;
    pending: number;
    delivered: number;
    cancelled: number;
    activeProducts: number;
    openNow: number;
    restaurants: number;
    ratingAvg: number;
    ratingCount: number;
    ratingDeliveryAvg: number | null;
  };
  today: { orders: number; delivered: number; pending: number; revenue: number };
  week: { orders: number; delivered: number; revenue: number; avgTicket: number };
  byStatus: Array<{ status: OrderStatus; count: number }>;
  series: Array<{ date: string; orders: number; revenue: number }>;
  topProducts: Array<{ name: string; quantity: number; orders: number; revenue: number }>;
}
