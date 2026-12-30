import { IsBoolean, IsNumber, IsOptional, IsString, MaxLength } from 'class-validator';

export class CreateRestaurantDto {
  @IsString()
  @MaxLength(80)
  name!: string;

  @IsString()
  @MaxLength(120)
  category!: string;

  @IsString()
  address!: string;

  @IsString()
  city!: string;

  @IsNumber()
  lat!: number;

  @IsNumber()
  lng!: number;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsNumber()
  minOrder?: number;

  @IsOptional()
  @IsNumber()
  deliveryFee?: number;

  @IsOptional()
  @IsNumber()
  prepTimeMin?: number;

  @IsOptional()
  @IsBoolean()
  autoAccept?: boolean;
}

export class UpdateRestaurantDto {
  @IsOptional() @IsString() @MaxLength(80) name?: string;
  @IsOptional() @IsString() @MaxLength(120) category?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsString() address?: string;
  @IsOptional() @IsString() city?: string;
  @IsOptional() @IsNumber() lat?: number;
  @IsOptional() @IsNumber() lng?: number;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsNumber() minOrder?: number;
  @IsOptional() @IsNumber() deliveryFee?: number;
  @IsOptional() @IsNumber() prepTimeMin?: number;
  @IsOptional() @IsBoolean() isOpen?: boolean;
  @IsOptional() @IsBoolean() autoAccept?: boolean;
}

export class RestaurantQueryDto {
  @IsOptional() @IsString() search?: string;
  @IsOptional() @IsString() category?: string;
  @IsOptional() @IsBoolean() openNow?: boolean;
  @IsOptional() @IsNumber() minRating?: number;
  @IsOptional() @IsNumber() lat?: number;
  @IsOptional() @IsNumber() lng?: number;
  @IsOptional() @IsNumber() page?: number;
  @IsOptional() @IsNumber() limit?: number;
  @IsOptional() @IsString() sort?: string; // distance | rating | name
}
