import { IsInt, IsOptional, IsString, IsUUID, Max, Min } from 'class-validator';

export class CreateReviewDto {
  @IsUUID()
  orderId!: string;

  @IsInt()
  @Min(1)
  @Max(5)
  foodStars!: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(5)
  deliveryStars?: number;

  @IsOptional()
  @IsString()
  comment?: string;
}
