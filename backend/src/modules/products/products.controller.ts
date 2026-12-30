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
import { ProductsService } from './products.service';
import {
  CreateCategoryDto,
  CreateProductDto,
  ProductQueryDto,
  UpdateProductDto,
} from './dto';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';

@ApiTags('products')
@Controller()
export class ProductsController {
  constructor(private readonly service: ProductsService) {}

  @Public()
  @Get('products')
  list(@Query() query: ProductQueryDto) {
    return this.service.list(query);
  }

  @ApiBearerAuth()
  @Roles(Role.MERCHANT, Role.ADMIN)
  @Post('categories')
  createCategory(@CurrentUser() user: AuthUser, @Body() dto: CreateCategoryDto) {
    return this.service.createCategory(user.id, dto);
  }

  @ApiBearerAuth()
  @Roles(Role.MERCHANT, Role.ADMIN)
  @Post('products')
  createProduct(@CurrentUser() user: AuthUser, @Body() dto: CreateProductDto) {
    return this.service.createProduct(user.id, dto);
  }

  @ApiBearerAuth()
  @Roles(Role.MERCHANT, Role.ADMIN)
  @Patch('products/:id')
  updateProduct(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateProductDto,
  ) {
    return this.service.updateProduct(user.id, id, dto);
  }

  @ApiBearerAuth()
  @Roles(Role.MERCHANT, Role.ADMIN)
  @Patch('products/:id/toggle')
  toggle(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.toggleAvailability(user.id, id);
  }

  @ApiBearerAuth()
  @Roles(Role.MERCHANT, Role.ADMIN)
  @Delete('products/:id')
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.removeProduct(user.id, id);
  }
}
