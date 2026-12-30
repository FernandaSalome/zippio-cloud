import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { RestaurantsService } from './restaurants.service';
import { CreateRestaurantDto, RestaurantQueryDto, UpdateRestaurantDto } from './dto';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';

@ApiTags('restaurants')
@Controller('restaurants')
export class RestaurantsController {
  constructor(private readonly service: RestaurantsService) {}

  @Public()
  @Get()
  list(@Query() query: RestaurantQueryDto) {
    return this.service.list(query);
  }

  @ApiBearerAuth()
  @Get('mine')
  mine(@CurrentUser() user: AuthUser) {
    return this.service.mine(user.id);
  }

  /** Métricas del panel (dashboard): hoy, 7 días, estados, top productos. */
  @ApiBearerAuth()
  @Roles(Role.MERCHANT, Role.ADMIN)
  @Get('mine/stats')
  stats(@CurrentUser() user: AuthUser) {
    return this.service.stats(user);
  }

  @Public()
  @Get(':idOrSlug')
  getOne(@Param('idOrSlug') idOrSlug: string) {
    return this.service.getOne(idOrSlug);
  }

  @Public()
  @Get(':id/categories')
  categories(@Param('id') id: string) {
    return this.service.categories(id);
  }

  @ApiBearerAuth()
  @Roles(Role.MERCHANT, Role.ADMIN)
  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateRestaurantDto) {
    return this.service.create(user.id, dto);
  }

  @ApiBearerAuth()
  @Roles(Role.MERCHANT, Role.ADMIN)
  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateRestaurantDto,
  ) {
    return this.service.update(id, user.id, dto);
  }

  @ApiBearerAuth()
  @Roles(Role.MERCHANT, Role.ADMIN)
  @Delete(':id')
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.remove(id, user.id);
  }
}
