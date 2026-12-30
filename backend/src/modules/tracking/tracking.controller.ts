import { Body, Controller, ForbiddenException, Get, Inject, Param, Post, Query, forwardRef } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { TrackingService } from './tracking.service';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { OrdersGateway } from '../orders/orders.gateway';
import { IsNumber, IsOptional, IsString } from 'class-validator';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';

class LocationDto {
  @IsNumber() lat!: number;
  @IsNumber() lng!: number;
  @IsOptional() @IsNumber() heading?: number;
  /** Si se envía, la posición se retransmite en vivo a la sala del pedido. */
  @IsOptional() @IsString() orderId?: string;
}

class NearbyQueryDto {
  @IsNumber() lat!: number;
  @IsNumber() lng!: number;
  @IsOptional() @IsNumber() radiusKm?: number;
}

@ApiTags('tracking')
@Controller('tracking')
export class TrackingController {
  constructor(
    private readonly service: TrackingService,
    private readonly prisma: PrismaService,
    @Inject(forwardRef(() => OrdersGateway))
    private readonly gateway: OrdersGateway,
  ) {}

  /** Snapshot público del pedido para la pantalla de seguimiento. */
  @Public()
  @Get('order/:id')
  orderSnapshot(@Param('id') id: string) {
    return this.service.orderSnapshot(id);
  }

  /** REST alternativo para reportar posición (fallback del WebSocket). */
  @ApiBearerAuth()
  @Roles(Role.COURIER)
  @Post('location')
  async pushLocation(@CurrentUser() user: AuthUser, @Body() dto: LocationDto) {
    const courier = await this.prisma.courier.findUnique({
      where: { userId: user.id },
      select: { id: true },
    });
    if (!courier) throw new ForbiddenException('Perfil de repartidor no encontrado');

    await this.service.updateCourierLocation(courier.id, {
      lat: dto.lat,
      lng: dto.lng,
    });

    // Difundir en vivo a la sala del pedido (mismo evento que el WebSocket)
    if (dto.orderId) {
      const order = await this.prisma.order.findUnique({
        where: { id: dto.orderId },
        select: { courierId: true },
      });
      if (order?.courierId === courier.id) {
        this.gateway.emitCourierLocation(
          dto.orderId,
          courier.id,
          { lat: dto.lat, lng: dto.lng },
          dto.heading,
        );
      }
    }

    return { ok: true };
  }

  @ApiBearerAuth()
  @Roles(Role.MERCHANT, Role.ADMIN)
  @Get('couriers/nearby')
  nearby(@Query() query: NearbyQueryDto) {
    return this.service.nearbyCouriers(
      { lat: query.lat, lng: query.lng },
      query.radiusKm,
    );
  }
}
