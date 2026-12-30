import {
  Injectable,
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { CreateReviewDto } from './dto';

@Injectable()
export class ReviewsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(clientId: string, dto: CreateReviewDto) {
    const order = await this.prisma.order.findUnique({
      where: { id: dto.orderId },
      select: {
        id: true,
        clientId: true,
        status: true,
        restaurantId: true,
        courierId: true,
      },
    });
    if (!order || order.clientId !== clientId) {
      throw new NotFoundException('Pedido no encontrado');
    }
    if (order.status !== 'DELIVERED') {
      throw new BadRequestException('Solo puedes reseñar pedidos entregados');
    }

    const existing = await this.prisma.review.findUnique({
      where: { orderId: order.id },
      select: { id: true },
    });
    if (existing) throw new ConflictException('Ya dejaste tu reseña');

    const review = await this.prisma.review.create({
      data: {
        orderId: order.id,
        clientId,
        restaurantId: order.restaurantId,
        courierId: order.courierId,
        foodStars: dto.foodStars,
        deliveryStars: dto.deliveryStars,
        comment: dto.comment,
      },
    });

    // Recalcular promedios (barato: agregación sobre índices; a escala, rollup en cola)
    await this.recomputeRestaurantRating(order.restaurantId);
    if (order.courierId) await this.recomputeCourierRating(order.courierId);

    return review;
  }

  async listByRestaurant(restaurantId: string) {
    const reviews = await this.prisma.review.findMany({
      where: { restaurantId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: { client: { select: { fullName: true } } },
    });
    return reviews.map(({ client, ...rest }) => ({
      ...rest,
      author: client.fullName,
    }));
  }

  private async recomputeRestaurantRating(restaurantId: string) {
    const agg = await this.prisma.review.aggregate({
      where: { restaurantId },
      _avg: { foodStars: true },
      _count: true,
    });
    await this.prisma.restaurant.update({
      where: { id: restaurantId },
      data: {
        ratingAvg: +(agg._avg.foodStars ?? 0).toFixed(1),
        ratingCount: agg._count,
      },
    });
  }

  private async recomputeCourierRating(courierId: string) {
    const agg = await this.prisma.review.aggregate({
      where: { courierId, NOT: { deliveryStars: null } },
      _avg: { deliveryStars: true },
      _count: true,
    });
    await this.prisma.courier.update({
      where: { id: courierId },
      data: {
        ratingAvg: +(agg._avg.deliveryStars ?? 0).toFixed(1),
        ratingCount: agg._count,
      },
    });
  }
}
