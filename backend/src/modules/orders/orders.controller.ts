import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { OrdersService } from './orders.service';
import {
  CancelOrderDto,
  CourierActionDto,
  CreateOrderDto,
  DecisionDto,
  ListOrdersQueryDto,
} from './dto';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';

@ApiTags('orders')
@ApiBearerAuth()
@Controller('orders')
export class OrdersController {
  constructor(private readonly service: OrdersService) {}

  /** Crear pedido (cliente). */
  @Roles(Role.CLIENT)
  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateOrderDto) {
    return this.service.create(user.id, dto);
  }

  /** Listado según rol: CLIENT / MERCHANT / AVAILABLE (repartidor) / MINE / ALL. */
  @Get()
  list(@CurrentUser() user: AuthUser, @Query() query: ListOrdersQueryDto) {
    return this.service.list(user, query);
  }

  @Get(':id')
  getOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.getOne(id, user);
  }

  /** Pasarela simulada (en producción: confirmación por webhook de Stripe). */
  @Roles(Role.CLIENT)
  @Post(':id/pay')
  pay(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.pay(id, user);
  }

  /** Comercio: aceptar o rechazar el pedido entrante. */
  @Roles(Role.MERCHANT, Role.ADMIN)
  @Post(':id/decision')
  decide(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: DecisionDto,
  ) {
    return this.service.decide(id, user, dto);
  }

  /** Comercio: marcar pedido listo para recoger → avisa a repartidores cercanos. */
  @Roles(Role.MERCHANT, Role.ADMIN)
  @Post(':id/ready')
  ready(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.markReady(id, user);
  }

  /** Repartidor: reclamar un pedido de la bandeja (optimista). */
  @Roles(Role.COURIER)
  @Post(':id/claim')
  claim(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.claim(id, user);
  }

  /** Repartidor: PICK_UP → START_DELIVERY → DELIVER. */
  @Roles(Role.COURIER)
  @Post(':id/status')
  updateStatus(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: CourierActionDto,
  ) {
    return this.service.updateStatus(id, user, dto);
  }

  /** Cliente: cancelar antes de ser asignado. */
  @Roles(Role.CLIENT)
  @Post(':id/cancel')
  cancel(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: CancelOrderDto,
  ) {
    return this.service.cancelByClient(id, user, dto);
  }
}
