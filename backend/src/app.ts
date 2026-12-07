import express = require('express');
import cors = require('cors');
import dotenv = require('dotenv');
import path = require('path');
import swaggerUi = require('swagger-ui-express');
import YAML = require('yamljs');

import authRouter from './routes/auth';
import ticketsRouter from './routes/tickets';
import emailWebhookRouter from './routes/emailWebhook';
import {
  requireAuth,
  requireTenant,
  type AuthenticatedRequest,
} from './middleware/auth';

dotenv.config();

const app = express();
const openapi = YAML.load(path.join(__dirname, '../openapi.yaml'));

app.use(cors());
app.use(express.json());
app.use('/docs', swaggerUi.serve, swaggerUi.setup(openapi));
app.use(authRouter);
app.use(ticketsRouter);
app.use(emailWebhookRouter);

app.get('/api/v1/health', (_req, res) => {
  res.status(200).json({ status: 'UP', service: 'DeskOps Ticketing Core' });
});

app.get('/api/v1/me', requireAuth, requireTenant, (req, res) => {
  const auth = (req as AuthenticatedRequest).auth!;

  res.status(200).json({
    userId: auth.userId,
    organisationId: res.locals.organisationId,
    role: auth.role,
  });
});

export default app;