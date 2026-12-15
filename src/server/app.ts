import express, { type ErrorRequestHandler } from 'express';
import helmet from 'helmet';
import { addAuthRoutes, type Settings } from './modules/accounts/auth.ts';
import type { Database } from './db.ts';
import { HttpError } from './http.ts';
import { addInvitationRoutes } from './modules/accounts/invitations.ts';
import { organizationRoutes } from './modules/organizations/organizations.ts';
import { cookieToken } from './security.ts';
import { productRoutes } from './modules/products/products.ts';
import { stockRoutes } from './modules/stock/stock.ts';
import { purchaseOrderRoutes } from './modules/purchase-orders/purchase-orders.ts';
import { salesOrderRoutes } from './modules/sales-orders/sales-orders.ts';
import { bulkCountRoutes } from './modules/stock/bulk-counts.ts';

export function createApp(db: Database, settings: Settings, assets?: string) {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet({ contentSecurityPolicy: { directives: { upgradeInsecureRequests: settings.secure ? [] : null } } }));

  const api = express.Router();
  api.use((request, response, next) => {
    response.set('Cache-Control', 'no-store');
    if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return next();
    const origin = request.get('origin');
    if ((origin && origin !== settings.origin) || (!origin && cookieToken(request, settings.secure))) {
      return next(new HttpError(403, 'This request did not come from the workspace.'));
    }
    const hasBody = Boolean(request.get('transfer-encoding')) || Number(request.get('content-length') || 0) > 0;
    if (hasBody && !request.is('application/json')) return next(new HttpError(415, 'Send the request as JSON.'));
    next();
  });
  api.use(express.json({ limit: '512kb' }));
  addAuthRoutes(api, db, settings);
  addInvitationRoutes(api, db, settings);
  api.use('/organizations/:organizationId', bulkCountRoutes(db,settings), purchaseOrderRoutes(db,settings), salesOrderRoutes(db,settings), stockRoutes(db,settings), productRoutes(db, settings), organizationRoutes(db, settings));
  api.use((_request, _response, next) => next(new HttpError(404, 'This address is unavailable.')));
  app.use('/api', api);
  if (assets) {
    app.use(express.static(assets, { dotfiles: 'deny' }));
    app.get(/.*/, (request,response,next)=>{
      if(request.path.startsWith('/api')||/\.[^/]+$/.test(request.path)||!request.accepts('html'))return next();
      response.sendFile('index.html',{root:assets});
    });
  }

  const handleError: ErrorRequestHandler = (error, _request, response, next) => {
    if (response.headersSent) return next(error);
    if (error instanceof HttpError) return response.status(error.status).json({ error: error.message });
    if (error?.type === 'entity.parse.failed') return response.status(400).json({ error: 'The request contains invalid JSON.' });
    if (error?.type === 'entity.too.large') return response.status(413).json({ error: 'This request is too large.' });
    console.error('Unexpected application error:', error instanceof Error ? error.name : 'Unknown');
    response.status(500).json({ error: 'The request could not be completed. Try again.' });
  };
  app.use(handleError);
  return app;
}
