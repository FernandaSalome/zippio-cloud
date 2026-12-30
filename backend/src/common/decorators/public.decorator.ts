import { SetMetadata } from '@nestjs/common';

/** Marca un endpoint como público (sin JWT). */
export const Public = () => SetMetadata('public', true);
