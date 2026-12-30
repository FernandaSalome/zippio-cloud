import { Injectable, NotFoundException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../../infra/prisma/prisma.service';
import {
  CreateCategoryDto,
  CreateProductDto,
  ProductQueryDto,
  UpdateProductDto,
} from './dto';

@Injectable()
export class ProductsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: ProductQueryDto) {
    const products = await this.prisma.product.findMany({
      where: {
        ...(query.restaurantId ? { restaurantId: query.restaurantId } : {}),
        ...(query.onlyAvailable ? { isAvailable: true } : {}),
        ...(query.search
          ? { name: { contains: query.search, mode: 'insensitive' } }
          : {}),
      },
      orderBy: [{ restaurantId: 'asc' }, { sortOrder: 'asc' }],
      take: 200,
      include: {
        restaurant: { select: { id: true, name: true, slug: true } },
        category: { select: { id: true, name: true } },
      },
    });
    return {
      items: products.map((p) => ({ ...p, price: Number(p.price) })),
    };
  }

  async createCategory(ownerId: string, dto: CreateCategoryDto) {
    await this.assertOwnership(dto.restaurantId, ownerId);
    return this.prisma.category.create({
      data: {
        restaurantId: dto.restaurantId,
        name: dto.name,
        sortOrder: dto.sortOrder ?? 0,
      },
    });
  }

  async createProduct(ownerId: string, dto: CreateProductDto) {
    await this.assertOwnership(dto.restaurantId, ownerId);
    if (dto.categoryId) {
      const cat = await this.prisma.category.findFirst({
        where: { id: dto.categoryId, restaurantId: dto.restaurantId },
        select: { id: true },
      });
      if (!cat) throw new NotFoundException('Categoría inválida para este comercio');
    }

    const product = await this.prisma.product.create({
      data: {
        restaurantId: dto.restaurantId,
        categoryId: dto.categoryId,
        name: dto.name,
        description: dto.description,
        imageUrl: dto.imageUrl,
        price: dto.price,
        stock: dto.stock ?? 0,
        stockControl: dto.stockControl ?? false,
        isAvailable: dto.isAvailable ?? true,
        preparationTime: dto.preparationTime,
        sortOrder: dto.sortOrder ?? 0,
      },
    });
    return { ...product, price: Number(product.price) };
  }

  async updateProduct(ownerId: string, productId: string, dto: UpdateProductDto) {
    const product = await this.prisma.product.findUnique({
      where: { id: productId },
      select: { id: true, restaurantId: true },
    });
    if (!product) throw new NotFoundException('Producto no encontrado');
    await this.assertOwnership(product.restaurantId, ownerId);

    const updated = await this.prisma.product.update({
      where: { id: productId },
      data: dto,
    });
    return { ...updated, price: Number(updated.price) };
  }

  /** Alta/baja rápida de disponibilidad (para agotar un plato en horas pico). */
  async toggleAvailability(ownerId: string, productId: string) {
    const product = await this.prisma.product.findUnique({
      where: { id: productId },
      select: { id: true, restaurantId: true, isAvailable: true },
    });
    if (!product) throw new NotFoundException('Producto no encontrado');
    await this.assertOwnership(product.restaurantId, ownerId);

    const updated = await this.prisma.product.update({
      where: { id: productId },
      data: { isAvailable: !product.isAvailable },
    });
    return { id: updated.id, isAvailable: updated.isAvailable };
  }

  async removeProduct(ownerId: string, productId: string) {
    const product = await this.prisma.product.findUnique({
      where: { id: productId },
      select: { id: true, restaurantId: true },
    });
    if (!product) throw new NotFoundException('Producto no encontrado');
    await this.assertOwnership(product.restaurantId, ownerId);
    await this.prisma.product.delete({ where: { id: productId } });
    return { deleted: true };
  }

  private async assertOwnership(restaurantId: string, ownerId: string) {
    const owned = await this.prisma.restaurant.findFirst({
      where: { id: restaurantId, ownerId },
      select: { id: true },
    });
    if (!owned) throw new ForbiddenException('No es tu comercio');
  }
}
