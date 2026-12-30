import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { UpdateCourierStatusDto } from './dto';

@Injectable()
export class CouriersService {
  constructor(private readonly prisma: PrismaService) {}

  /** Perfil del repartidor autenticado (estado, rating, entregas). */
  async me(userId: string) {
    const courier = await this.prisma.courier.findUnique({
      where: { userId },
      include: {
        user: { select: { id: true, fullName: true, email: true, phone: true } },
      },
    });
    if (!courier) throw new NotFoundException('Perfil de repartidor no encontrado');
    return courier;
  }

  /** Activar/desactivar línea y disponibilidad (necesario para reclamar pedidos). */
  async updateStatus(userId: string, dto: UpdateCourierStatusDto) {
    const existing = await this.prisma.courier.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!existing) throw new NotFoundException('Perfil de repartidor no encontrado');

    return this.prisma.courier.update({
      where: { id: existing.id },
      data: {
        ...(dto.isOnline !== undefined ? { isOnline: dto.isOnline } : {}),
        ...(dto.isAvailable !== undefined ? { isAvailable: dto.isAvailable } : {}),
        ...(dto.isOnline === true ? { lastLocationAt: new Date() } : {}),
      },
    });
  }
}
