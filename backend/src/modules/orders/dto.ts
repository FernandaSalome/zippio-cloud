import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  ValidateNested,
} from 'class-validator';

export class OrderItemDto {
  @IsUUID()
  productId!: string;

  @IsInt()
  @Type(() => Number)
  quantity!: number;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class CreateOrderDto {
  @IsUUID()
  addressId!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => OrderItemDto)
  items!: OrderItemDto[];

  @IsOptional()
  @IsString()
  note?: string;

  @IsOptional()
  @IsIn(['CARD', 'CASH', 'WALLET'])
  paymentMethod?: 'CARD' | 'CASH' | 'WALLET';
}

export class DecisionDto {
  @IsEnum(['ACCEPT', 'REJECT'])
  action!: 'ACCEPT' | 'REJECT';

  @IsOptional()
  @IsString()
  reason?: string;
}

/** Acciones que puede ejecutar el repartidor sobre SU pedido. */
export class CourierActionDto {
  @IsEnum(['PICK_UP', 'START_DELIVERY', 'DELIVER'])
  action!: 'PICK_UP' | 'START_DELIVERY' | 'DELIVER';
}

export class CancelOrderDto {
  @IsOptional()
  @IsString()
  reason?: string;
}

export class ListOrdersQueryDto {
  @IsOptional()
  @IsIn(['CLIENT', 'MERCHANT', 'AVAILABLE', 'MINE', 'ALL'])
  view?: 'CLIENT' | 'MERCHANT' | 'AVAILABLE' | 'MINE' | 'ALL';

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  limit?: number;
}
