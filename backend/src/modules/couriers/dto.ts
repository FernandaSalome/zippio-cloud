import { IsBoolean, IsOptional } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

/** Cambiar disponibilidad del repartidor (en línea / aceptando pedidos). */
export class UpdateCourierStatusDto {
  @ApiPropertyOptional({ description: 'El repartidor está en línea' })
  @IsOptional()
  @IsBoolean()
  isOnline?: boolean;

  @ApiPropertyOptional({ description: 'El repartidor acepta nuevos pedidos' })
  @IsOptional()
  @IsBoolean()
  isAvailable?: boolean;
}
