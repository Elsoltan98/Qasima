import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module.js';
import { configureApp } from './setup.js';

// rawBody keeps the exact bytes Stripe signed, for webhook verification.
const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true });
configureApp(app);
app.set('trust proxy', 1);

const doc = new DocumentBuilder()
  .setTitle('Qasima API')
  .setDescription('Invoices, payment links, payments and refunds for small merchants.')
  .setVersion('1.0')
  .addBearerAuth()
  .build();
SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, doc));

await app.listen(app.get(ConfigService).get<number>('PORT')!);
