import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { INestApplication } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { onRequest } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { defineSecret } from 'firebase-functions/params';
import { runEntryReminderJob } from './notifications/infrastructure/reminder-job';
import { globalPipes } from './shared/infrastructure/route-id.pipe';
import { globalFilters } from './shared/infrastructure/validation-log.filter';
import express from 'express';
import { ExpressAdapter } from '@nestjs/platform-express';

let cachedApp: express.Express;

async function createNestServer(
  expressInstance: express.Express,
): Promise<INestApplication> {
  const app = await NestFactory.create(
    AppModule,
    new ExpressAdapter(expressInstance),
    { bodyParser: false },
  );

  app.enableCors({
    origin: true, // In production, replace with your frontend URL
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE',
    credentials: true,
  });

  app.useGlobalPipes(...globalPipes());
  app.useGlobalFilters(...globalFilters());

  const config = new DocumentBuilder()
    .setTitle('Account V2 API')
    .setDescription('The Account V2 API description')
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api', app, document);

  await app.init();
  return app;
}

// Firebase Function export
export const api = onRequest(
  { region: 'europe-west1', memory: '512MiB' },
  async (req, res) => {
    console.log(
      `[CloudFunction] ${req.method} ${req.url} - Auth: ${req.headers.authorization ? 'present' : 'missing'}`,
    );
    if (!cachedApp) {
      const expressApp = express();
      expressApp.use(express.json({ limit: '10mb' }));
      expressApp.use(express.urlencoded({ limit: '10mb', extended: true }));
      await createNestServer(expressApp);
      cachedApp = expressApp;
    }
    // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
    cachedApp(req as any, res as any);
  },
);

// Secrets liés à la seule tâche : l'API n'y a pas accès.
const serviceRoleKey = defineSecret('SUPABASE_SERVICE_ROLE_KEY');
const vapidPrivateKey = defineSecret('VAPID_PRIVATE_KEY');

// Rappel de saisie : tous les jours à 9 h (Europe/Paris)
export const dailyEntryReminder = onSchedule(
  {
    region: 'europe-west1',
    schedule: '0 9 * * *',
    timeZone: 'Europe/Paris',
    retryCount: 0,
    secrets: [serviceRoleKey, vapidPrivateKey],
  },
  async () => {
    const summary = await runEntryReminderJob({
      serviceRoleKey: serviceRoleKey.value(),
      vapidPrivateKey: vapidPrivateKey.value(),
    });
    console.log(`[dailyEntryReminder] ${JSON.stringify(summary)}`);
  },
);

// Local development
async function bootstrap() {
  if (!process.env.FUNCTIONS_EMULATOR && !process.env.FIREBASE_CONFIG) {
    const expressApp = express();
    expressApp.use(express.json({ limit: '10mb' }));
    expressApp.use(express.urlencoded({ limit: '10mb', extended: true }));

    // Global logging middleware
    expressApp.use((req, res, next) => {
      console.log(
        `[Request] ${req.method} ${req.url} - Auth: ${req.headers.authorization ? 'present' : 'missing'}`,
      );
      next();
    });

    const app = await createNestServer(expressApp);
    await app.listen(process.env.PORT ?? 8080);
    console.log(
      `Application is running on: http://localhost:${process.env.PORT ?? 8080}`,
    );
  }
}

bootstrap().catch((err) => {
  console.error('Error during bootstrap:', err);
});
