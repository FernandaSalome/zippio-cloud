import { Body, Controller, Get, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { CouriersService } from './couriers.service';
import { UpdateCourierStatusDto } from './dto';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';

@ApiTags('couriers')
@ApiBearerAuth()
@Roles(Role.COURIER)
@Controller('couriers')
export class CouriersController {
  constructor(private readonly service: CouriersService) {}

  /** Perfil del repartidor autenticado. */
  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.service.me(user.id);
  }

  /** Activar/en línea + disponibilidad para reclamar. */
  @Patch('me')
  update(@CurrentUser() user: AuthUser, @Body() dto: UpdateCourierStatusDto) {
    return this.service.updateStatus(user.id, dto);
  }
}
