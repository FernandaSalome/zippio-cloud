import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe, Logger } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { createCloudStaticHandler } from './common/middleware/cloud-static.middleware';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // Detrás de Caddy / Render / Railway: respeta X-Forwarded-* (IP real, HTTPS).
  app.set('trust proxy', 1);

  // En Render sirve landing, APK y webs antes del router de Nest (sin prefijo /api).
  if (process.env.ZIPPIO_CLOUD === '1') {
    app.use(createCloudStaticHandler());
  }

  app.setGlobalPrefix('api');

  // CORS: por defecto cualquier origen (apps móviles + webs en dominios distintos).
  // En producción se puede restringir con CORS_ORIGINS="https://a.com,https://b.com".
  const allowedOrigins = (process.env.CORS_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
  app.enableCors({
    origin: allowedOrigins.length > 0 ? allowedOrigins : true,
    credentials: true,
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );
  app.useGlobalFilters(new HttpExceptionFilter());
  app.enableShutdownHooks();

  const swaggerConfig = new DocumentBuilder()
    .setTitle('Zippio API')
    .setDescription('API de la plataforma Zippio: cliente, repartidor y comercio')
    .setVersion('0.2.0')
    .addBearerAuth()
    .build();
  SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, swaggerConfig));

  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port, '0.0.0.0');

  Logger.log(`🚀  Zippio API escuchando en el puerto ${port} (prefijo /api)`, 'Bootstrap');
  Logger.log(`📄  Documentación Swagger: /docs`, 'Bootstrap');
}
void bootstrap();
