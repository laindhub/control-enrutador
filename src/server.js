import { createPresenterRouter, presenterAccess } from './routes/presenters.js';
import { enableSalonSession, restoreSalonSession, allowSalonFrame } from './presenter-embed.js';
import { startLeadSync, stopLeadSync } from './lead-sync-runner.js';
process.once('SIGTERM', () => { stopLeadSync().finally(() => process.exit(0)); });
process.once('SIGINT', () => { stopLeadSync().finally(() => process.exit(0)); });
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync, existsSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import { createHash, randomBytes } from 'node:crypto';
import express from 'express';
import compression from 'compression';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { Server as SocketIOServer } from 'socket.io';
import { config, validateConfig } from './config.js';
import { publicStartupError } from './startup-error.js';
import { pool } from './db.js';
import { cleanupExpiredRecords, initializeDatabase } from './schema.js';
import {
  attachLocals,
  authenticate,
  invalidateSession,
  requireAuth,
  requireOperator,
  requireRole,
  sessionMiddleware,
  validateSessionUser,
  verifyCsrf,
} from './auth.js';
import { destinationForUser } from './navigation.js';
import { createApiRouter } from './routes/api.js';
import { createHorariosAiRouter } from './routes/horarios-ai.js';
import { createRotationRouter } from './routes/rotacion.js';
import { createAdminRouter } from './routes/admin.js';
import {
  alphaRoleFor,
  createDemoRouter,
  listAlphaPeople,
  requireAlphaAccess,
} from './routes/demo.js';
import { createAiDemoRouter } from './routes/ai-demo.js';
import { PROJECT_CATALOG } from './ai-demo-knowledge.js';
import { CRM_TEST_URL, cspForCrmIframe } from './iframe-probe.js';
import { resolveOfficialPresentation } from './official-presentation.js';
import { resolveIntroVideo } from './intro-video.js';
import { createTvMediaStore } from './tv-media.js';
import { createRespaldoRouter } from './respaldo/router.js';
import { prepareRespaldoLogin, loginWhenPrimaryOffline, tryRespaldoLogin } from './respaldo/login.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const publicRoot = path.join(root, 'public');
const assetHashes = new Map();

function assetUrl(relativePath) {
  const normalizedPath = String(relativePath).replace(/^\/+/, '');
  if (normalizedPath.includes('..')) throw new Error('Ruta de recurso inválida.');

  if (!assetHashes.has(normalizedPath)) {
    const content = readFileSync(path.join(publicRoot, normalizedPath));
    assetHashes.set(normalizedPath, createHash('sha256').update(content).digest('hex').slice(0, 12));
  }

  return `/assets/${normalizedPath}?v=${assetHashes.get(normalizedPath)}`;
}

let startupState = 'starting';
let startupError = null;
let cleanupTimer = null;

const app = express();
const server = http.createServer(app);
const io = new SocketIOServer(server, {
  serveClient: true,
  transports: ['polling'],
  pingInterval: 20_000,
  pingTimeout: 15_000,
});

if (config.env === 'production') app.set('trust proxy', 1);
app.set('view engine', 'ejs');
app.set('views', path.join(root, 'views'));
app.locals.assetUrl = assetUrl;
app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  next();
});

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'],
        connectSrc: ["'self'", 'ws:', 'wss:'],
        fontSrc: ["'self'"],
      },
    },
  }),
);
app.use(compression());
app.use(express.json({ limit: '200kb' }));
app.use(express.urlencoded({ extended: false, limit: '50kb' }));
// Preserve the independent login form nonce when the main login rerenders errors.
app.use(function preserveRespaldoCsrf(req, res, next) {
  res.locals.respaldoLoginCsrf = String(req.body?._backup_csrf || '');
  next();
});

// Respaldo is an isolated operational system: mount it before the main DB readiness gate
// and before the main session middleware so a CRM outage cannot disable this service.
// Public assets must stay available when the main MySQL fails,
// so the shared login page can still load its official CSS and logo.
app.use('/assets', express.static(publicRoot, {
  maxAge: '1y',
  etag: true,
  immutable: true,
  setHeaders: (res) => {
    const version = String(res.req.query.v || '');
    if (/^[a-f0-9]{12}$/.test(version)) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    } else {
      res.setHeader('Cache-Control', 'no-cache, must-revalidate');
    }
  },
}));

// Inloop: standalone UI prototype, no access to production data or sessions.
app.get(['/inloop', '/inloop/'], (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.sendFile(path.join(publicRoot, 'inloop', 'index.html'));
});

app.use('/respaldo', createRespaldoRouter());

// Public, browser-local team schedule; independent of database and authentication.
app.get('/horarios', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.render('horarios');
});

app.use('/horarios/solicitudes', createHorariosAiRouter());

// Public talk rotation with independent database synchronization; no account required.
app.use('/api/rotacion', createRotationRouter());
app.get(['/rotacion', '/rotacion/'], (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.render('rotacion');
});

// Same public /login UI for both independent systems.
// Backup authentication does NOT use the main app's session database.
app.get('/login', prepareRespaldoLogin, loginWhenPrimaryOffline(() => startupState));
app.post('/login', tryRespaldoLogin);


// Public installation/download page. Independent from CRM/database startup.
const impressionZip = path.join(publicRoot,'assets','impresion','Impresion_Mas_Duenos_2.3.1.zip');
app.get('/impresion', (_req,res) => {
  res.setHeader('Cache-Control','no-store');
  res.render('impression', { downloadable:existsSync(impressionZip) });
});
app.get('/impresion/descargar', (_req,res,next) => {
  if (!existsSync(impressionZip)) return res.status(503).type('text/plain').send('La extensión todavía no está publicada.');
  res.setHeader('Cache-Control','no-store');
  res.download(impressionZip,'Impresion_Mas_Duenos_2.3.1.zip',next);
});

app.get('/health', async (req, res, next) => {
  if (startupState === 'starting') {
    return res.json({
      ok: true,
      ready: false,
      service: 'control-enrutador',
      stage: 'startup',
    });
  }

  if (startupState === 'failed') {
    return res.status(503).json({
      ok: false,
      service: 'control-enrutador',
      stage: 'startup',
      error: publicStartupError(startupError),
    });
  }

  // El diagnóstico completo necesita cargar la misma sesión que usa Seguimiento.
  // Se aplica solo aquí para conservar el healthcheck de arranque aun si MySQL falla.
  return sessionMiddleware(req, res, (sessionError) => {
    if (sessionError) return next(sessionError);
    healthDiagnostics(req)
      .then(({ status, body }) => res.status(status).json(body))
      .catch(next);
  });
});

// Android TV uses a separate versioned download API. This intentionally does
// not change the desktop presentation's fixed SHA-256 verification contract.
const tvMedia=createTvMediaStore({
  projectRoot:root,
  presentationPath:process.env.MAS_DUENOS_PRESENTATION_PATH||'',
  introductionPath:process.env.MAS_DUENOS_INTRO_PATH||'',
});
app.get('/tv/manifest.json',async(_req,res,next)=>{
  try{
    const manifest=await tvMedia.manifest();
    res.setHeader('Cache-Control','no-store');
    if(!manifest.presentation)return res.status(503).json({error:'PPTX no disponible',version:1});
    return res.json({
      version:1,
      presentation:((x)=>({url:x.url,size:x.size,sha256:x.sha256,modified:x.modified}))(manifest.presentation),
      introduction:manifest.introduction?
        ((x)=>({url:x.url,size:x.size,sha256:x.sha256,modified:x.modified}))(manifest.introduction):null,
    });
  }catch(e){return next(e);}
});
for(const [route,kind] of [
  ['/tv/media/presentation.pptx','presentation'],
  ['/tv/media/introduccion.mp4','introduction'],
]){
  app.get(route,async(_req,res,next)=>{
    try{
      const asset=await tvMedia.inspect(kind);
      res.setHeader('Cache-Control','no-store');
      if(!asset)return res.status(404).end();
      res.type(asset.mime);
      res.setHeader('X-Content-Type-Options','nosniff');
      return res.sendFile(asset.filename,error=>{if(error)next(error);});
    }catch(e){return next(e);}
  });
}

// Independent MP4 intro, stored alongside the verified PPTX in Hostinger.
// Register before the CRM startup guard, support HEAD and HTTP Range via sendFile.
app.get('/assets/presentaciones/introduccion.mp4',async (_req,res,next)=>{
  try{
    const filename=await resolveIntroVideo({
      projectRoot:root,
      presentationPath:process.env.MAS_DUENOS_PRESENTATION_PATH||'',
      configuredPath:process.env.MAS_DUENOS_INTRO_PATH||'',
    });
    res.setHeader('Cache-Control','public, max-age=120');
    if(!filename)return res.status(404).end();
    res.type('video/mp4');
    return res.sendFile(filename,error=>{if(error)next(error);});
  }catch(error){return next(error);}
});

// Serve the fixed, SHA-256-verified deck before the CRM startup readiness gate.
// Serves the original verified deck from the hosting account (or public/ if later added).
// HEAD uses the same validation as GET; never expose arbitrary hosting files.
app.get('/assets/presentaciones/mas-duenos-liniers.pptx', async (_req, res, next) => {
  try {
    const filename = await resolveOfficialPresentation({
      projectRoot: root,
      configuredPath: process.env.MAS_DUENOS_PRESENTATION_PATH || '',
    });
    res.setHeader('Cache-Control', 'no-store');
    if (!filename) return res.status(404).end();
    res.type('application/vnd.openxmlformats-officedocument.presentationml.presentation');
    return res.sendFile(filename, error => { if (error) next(error); });
  } catch (error) {
    return next(error);
  }
});

app.use((req, res, next) => {
  if (startupState === 'starting') {
    res.setHeader('Retry-After', '2');
    if (req.originalUrl.startsWith('/api/') || req.path === '/presentador/preparar') {
      return res.status(503).json({ error: 'La aplicación se está conectando. Reintentá en unos segundos.' });
    }
    return res.status(200).render('warming', { title: 'Conectando' });
  }
  if (startupState === 'ready') return next();

  const details = publicStartupError(startupError);
  if (req.originalUrl.startsWith('/api/')) {
    return res.status(503).json({ error: 'La aplicación no pudo inicializarse.', details });
  }
  return res.status(503).render('error', {
    title: 'Servicio no disponible',
    message: `No se pudo inicializar la aplicación (${details.code}). Revisá /health para el diagnóstico.`,
  });
});

// Visor local de PPTX: no requiere login ni almacena presentaciones.
// La CSP ampliada se aplica solo a este recurso, no a las rutas comerciales.
app.get('/presentacion', (_req, res) => {
  let csp = String(res.getHeader('Content-Security-Policy') || '');
  csp = csp
    .replace(/script-src ([^;]+)/, (all, sources) => 'script-src ' + sources + ' https://esm.sh')
    .replace(/connect-src ([^;]+)/, (all, sources) => 'connect-src ' + sources + ' https://esm.sh https://fonts.googleapis.com https://fonts.gstatic.com')
    .replace(/img-src ([^;]+)/, (all, sources) => 'img-src ' + sources + ' blob:')
    .replace(/font-src ([^;]+)/, (all, sources) => 'font-src ' + sources + ' blob: data: https://fonts.gstatic.com')
    .replace(/style-src ([^;]+)/, (all, sources) => 'style-src ' + sources + ' https://fonts.googleapis.com');
  res.setHeader('Content-Security-Policy', csp + '; media-src \'self\' blob: data: https:; worker-src \'self\' blob:');
  res.setHeader('Cache-Control', 'no-store');
  res.render('presentation', { title: 'Presentación · Salón Más Dueños' });
});

// Public diagnostic only: no stored lead data, no CRM proxy and no session required.
// Inbound CSP stays unchanged; only outgoing framing of the single CRM origin is allowed.
app.get('/prueba-iframe', (_req,res) => {
  res.setHeader('Content-Security-Policy', cspForCrmIframe(res.getHeader('Content-Security-Policy')));
  res.setHeader('Cache-Control','no-store');
  res.render('iframe-probe',{crmUrl:CRM_TEST_URL});
});

app.use(sessionMiddleware);
app.use(enableSalonSession);
app.use(validateSessionUser);
app.use(attachLocals);

app.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: 'Demasiados intentos. Esperá unos minutos antes de volver a intentar.',
});

app.get('/login', (req, res, next) => {
  // Preserve the SAME login page when an authenticated main-site user is
  // switching to the independently authenticated backup.
  if (req.query.respaldo === '1') return res.render('login', { title: 'Ingresar', error: null });
  if (req.session.user) {
    const destination = destinationForUser(req.session.user, { hasOperator: Boolean(req.session.operator) });
    if (destination === '/login') return invalidateSession(req, res, next);
    return res.redirect(destination);
  }
  return res.render('login', { title: 'Ingresar', error: null });
});

app.post('/login', loginLimiter, verifyCsrf, async (req, res, next) => {
  try {
    const user = await authenticate(String(req.body.username || ''), String(req.body.password || ''));
    if (!user) return res.status(401).render('login', { title: 'Ingresar', error: 'Usuario o contraseña incorrectos.' });
    const salonIntegration = req.session.salonIntegration;
    req.session.regenerate((error) => {
      if (error) return next(error);
      req.session.user = user;
      restoreSalonSession(req.session, salonIntegration);
      req.session.csrfToken = cryptoToken();
      req.session.save((saveError) => {
        if (saveError) return next(saveError);
        return res.redirect(destinationForUser(user));
      });
    });
  } catch (error) {
    next(error);
  }
});

app.post('/logout', verifyCsrf, requireAuth, (req, res, next) => {
  req.session.destroy((error) => {
    if (error) return next(error);
    res.clearCookie('control_enrutador_sid');
    return res.redirect('/login');
  });
});

app.get('/operator', requireAuth, requireRole('router'), async (_req, res) => {
  const [operators] = await pool.query(
    'SELECT id, name FROM operators WHERE active = TRUE ORDER BY sort_order, name',
  );
  res.render('operator', { title: '¿Quién está operando?', operators });
});

app.post('/operator', verifyCsrf, requireAuth, requireRole('router'), async (req, res, next) => {
  try {
    const operatorId = Number(req.body.operatorId);
    const [rows] = await pool.execute('SELECT id, name FROM operators WHERE id = ? AND active = TRUE', [operatorId]);
    if (!rows.length) return res.status(400).render('operator', { title: '¿Quién está operando?', operators: [], error: 'Selección inválida.' });
    req.session.operator = rows[0];
    req.session.save((error) => (error ? next(error) : res.redirect('/')));
  } catch (error) {
    next(error);
  }
});

app.get('/', requireAuth, requireRole('router'), requireOperator, (req, res) => {
  res.render('app', { title: 'Salón Más Dueños', operator: req.session.operator });
});

app.get('/presentador.webmanifest', (_req,res) => res.sendFile(path.join(publicRoot,'presentador.webmanifest')));
app.get('/presentador-sw.js', (_req,res) => res.set('Service-Worker-Allowed','/presentador').sendFile(path.join(publicRoot,'presentador-sw.js')));
app.get('/presentador/preparar', (_req,res) => res.set('Cache-Control','no-store').json({ready:true}));
app.get('/presentador/integrado', allowSalonFrame, (req,res,next) => {
  if (!req.session.user) return res.render('presenter-connect');
  return presenterAccess(req,res,() => res.render('presenter', { title:'Mis ventas', embedded:true }));
});
app.get('/presentador', enableSalonSession, requireAuth, presenterAccess, (_req, res) => res.render('presenter', { title: 'Mis ventas', embedded:false }));
app.use('/api/presenters', verifyCsrf, createPresenterRouter());

app.get('/admin', requireAuth, requireRole('admin'), (_req, res) => {
  res.render('admin', { title: 'Panel de administración' });
});

app.get('/demo', requireAuth, requireAlphaAccess, async (req, res, next) => {
  try {
    const role = alphaRoleFor(req);
    if (!role) return res.render('demo-role', { title: 'Elegir perfil demo' });
    if (role === 'ai') {
      const area = String(req.query.area || '').toLowerCase();
      if (!area) {
        return res.render('demo-ai-area', {
          title: 'Elegir área de seguimiento',
          canSwitchRole: req.session.user.role === 'demo',
        });
      }
      if (area === 'leads') {
        return res.render('demo-ai', {
          title: 'Seguimiento comercial',
          canSwitchRole: req.session.user.role === 'demo',
          projectCatalog: PROJECT_CATALOG,
        });
      }
      if (area === 'welcome') {
        return res.render('demo-welcome', {
          title: 'Equipo de bienvenida · Seguimiento',
          canSwitchRole: req.session.user.role === 'demo',
        });
      }
      return res.redirect('/demo');
    }
    if (role === 'router' || role === 'advisor') {
      if (!req.session.demoIdentity || req.session.demoIdentity.kind !== role) {
        const people = await listAlphaPeople(role);
        return res.render('demo-identity', { title: 'Elegir identidad', role, people });
      }
    }
    return res.render('demo', {
      title: `Alfa · ${role === 'admin' ? 'Administración' : role === 'router' ? 'Enrutadores' : 'Asesores'}`,
      role,
      identity: req.session.demoIdentity || null,
      canSwitchRole: req.session.user.role === 'demo',
    });
  } catch (error) {
    return next(error);
  }
});

app.post('/demo/role', verifyCsrf, requireAuth, requireAlphaAccess, (req, res, next) => {
  if (req.session.user.role !== 'demo') return res.redirect('/demo');
  const role = ['admin', 'router', 'advisor', 'ai'].includes(req.body.role) ? req.body.role : null;
  if (!role) return res.status(400).render('error', { title: 'Perfil inválido', message: 'Seleccioná un perfil demo válido.' });
  req.session.demoRole = role;
  delete req.session.demoIdentity;
  return saveRequestSession(req).then(() => res.redirect('/demo')).catch(next);
});

app.post('/demo/identity', verifyCsrf, requireAuth, requireAlphaAccess, async (req, res, next) => {
  try {
    const role = alphaRoleFor(req);
    if (!['router', 'advisor'].includes(role)) return res.redirect('/demo');
    const people = await listAlphaPeople(role);
    const selected = people.find((person) => Number(person.id) === Number(req.body.personId));
    if (!selected) {
      return res.status(400).render('demo-identity', {
        title: 'Elegir identidad', role, people, error: 'Seleccioná una persona válida.',
      });
    }
    req.session.demoIdentity = { id: selected.id, name: selected.name, kind: role };
    await saveRequestSession(req);
    return res.redirect('/demo');
  } catch (error) {
    return next(error);
  }
});

app.post('/demo/change-profile', verifyCsrf, requireAuth, requireAlphaAccess, (req, res, next) => {
  delete req.session.demoIdentity;
  if (req.session.user.role === 'demo') delete req.session.demoRole;
  return saveRequestSession(req).then(() => res.redirect('/demo')).catch(next);
});

app.post('/demo/change-identity', verifyCsrf, requireAuth, requireAlphaAccess, (req, res, next) => {
  delete req.session.demoIdentity;
  return saveRequestSession(req).then(() => res.redirect('/demo')).catch(next);
});

app.use('/api/demo', verifyCsrf, createDemoRouter(io));
app.use('/api/demo-ai', verifyCsrf, createAiDemoRouter());
app.use('/api', verifyCsrf, createApiRouter(io));
app.use('/api/admin', verifyCsrf, createAdminRouter(io));

app.use((_req, res) => res.status(404).render('error', { title: 'No encontrado', message: 'La página solicitada no existe.' }));
app.use((error, req, res, _next) => {
  const status = error.status || 500;
  const message = error.publicMessage || (status >= 500 ? 'Ocurrió un error inesperado.' : error.message);
  console.error('Error de aplicación:', { code: error?.code || null, status, message: error?.message || null });
  if (req.originalUrl.startsWith('/api/')) return res.status(status).json({ error: message });
  return res.status(status).render('error', { title: 'Error', message });
});

io.engine.use(sessionMiddleware);
io.use((socket, next) => {
  if (startupState !== 'ready') return next(new Error('service unavailable'));
  return socket.request.session?.user ? next() : next(new Error('unauthorized'));
});
io.on('connection', (socket) => {
  socket.emit('socket:ready', { connected: true });
});

initializeApplication();
server.listen(config.port, '0.0.0.0', () => {
  console.log(`Salón Más Dueños disponible en el puerto ${config.port}`);
});

async function initializeApplication() {
  try {
    validateConfig();
    await initializeWithRetry(() => initializeDatabase());
    startupState = 'ready';
    try { startLeadSync(); } catch { console.error('Sincronización de leads desactivada: revisá su configuración.'); }
    console.log('Salón Más Dueños inicializado correctamente.');

    cleanupExpiredRecords().catch((error) => console.error('No se pudo ejecutar la retención inicial:', error));

    cleanupTimer = setInterval(() => {
      cleanupExpiredRecords().catch((error) => console.error('No se pudo ejecutar la retención:', error));
    }, 24 * 60 * 60 * 1000);
    cleanupTimer.unref();
  } catch (error) {
    startupError = error;
    startupState = 'failed';
    console.error('Error durante el arranque de Salón Más Dueños:', error);
  }
}
async function initializeWithRetry(task, attempts = 5) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await task();
    } catch (error) {
      lastError = error;
      if (attempt === attempts) break;
      const delayMs = Math.min(1000 * (2 ** (attempt - 1)), 8000);
      console.error(`Inicialización fallida (intento ${attempt}/${attempts}). Reintentando en ${delayMs} ms.`, error);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}

function cryptoToken() {
  return randomBytes(32).toString('hex');
}

function saveRequestSession(req) {
  return new Promise((resolve, reject) => req.session.save((error) => (error ? reject(error) : resolve())));
}

async function healthDiagnostics(req) {
  const checkedAt = new Date().toISOString();
  const startedAt = Date.now();
  const sessionId = String(req.sessionID || '');
  const sessionFingerprint = sessionId
    ? createHash('sha256').update(sessionId).digest('hex').slice(0, 12)
    : null;
  const inMemoryLeads = Array.isArray(req.session?.aiDemoLeads) ? req.session.aiDemoLeads : null;
  const inMemoryWelcomeClients = Array.isArray(req.session?.welcomeDemoClients) ? req.session.welcomeDemoClients : null;

  try {
    const [[databaseInfo], [sessionRows]] = await Promise.all([
      pool.query('SELECT DATABASE() AS database_name, UTC_TIMESTAMP() AS database_time'),
      sessionId
        ? pool.execute(
          'SELECT expires, CHAR_LENGTH(data) AS bytes, data FROM user_sessions WHERE session_id = ? LIMIT 1',
          [sessionId],
        )
        : Promise.resolve([[]]),
    ]);

    const storedSession = sessionRows[0] || null;
    const storedData = parseStoredSession(storedSession?.data);
    const storedLeads = Array.isArray(storedData?.aiDemoLeads) ? storedData.aiDemoLeads : null;
    const storedWelcomeClients = Array.isArray(storedData?.welcomeDemoClients) ? storedData.welcomeDemoClients : null;
    const authenticated = Boolean(req.session?.user);
    const demoRole = alphaRoleFor(req);
    const sessionMatchesDatabase = storedSession
      ? JSON.stringify({
        leads: inMemoryLeads,
        welcomeClients: inMemoryWelcomeClients,
      }) === JSON.stringify({
        leads: storedLeads,
        welcomeClients: storedWelcomeClients,
      })
      : null;
    const warnings = [];

    if (!authenticated) warnings.push('Abrí /health en la misma pestaña donde iniciaste sesión para diagnosticar Seguimiento.');
    if (authenticated && !storedSession) warnings.push('La cookie existe, pero la fila de sesión no aparece en MySQL.');
    if (storedSession && sessionMatchesDatabase === false) warnings.push('La sesión cargada y la fila guardada en MySQL no coinciden.');
    if (authenticated && demoRole !== 'ai') warnings.push('La sesión no tiene seleccionado el perfil Seguimiento.');
    if (authenticated && inMemoryLeads?.length === 0) warnings.push('La sesión contiene una lista vacía de leads. Usá Reiniciar demo o registrá un lead nuevo.');

    return {
      status: 200,
      body: {
        ok: true,
        ready: true,
        service: 'control-enrutador',
        checkedAt,
        release: {
          version: process.env.npm_package_version || '1.0.0',
          commit: firstDefinedEnv('GIT_COMMIT_SHA', 'COMMIT_SHA', 'HOSTINGER_GIT_COMMIT', 'SOURCE_VERSION'),
          diagnosticRevision: 'demo-white-label-followup-v35',
        },
        instance: {
          fingerprint: createHash('sha256').update(`${os.hostname()}:${process.pid}`).digest('hex').slice(0, 12),
          uptimeSeconds: Math.round(process.uptime()),
          node: process.version,
        },
        database: {
          connected: true,
          name: databaseInfo[0]?.database_name || config.db.database,
          time: databaseInfo[0]?.database_time || null,
          latencyMs: Date.now() - startedAt,
        },
        messaging: {
          configured: Boolean(config.groq.apiKey),
          model: config.groq.model,
        },
        session: {
          authenticated,
          idFingerprint: sessionFingerprint,
          userRole: req.session?.user?.role || null,
          demoRole,
          rowPresentInDatabase: Boolean(storedSession),
          expiresAt: storedSession?.expires ? new Date(Number(storedSession.expires) * 1000).toISOString() : null,
          storedBytes: Number(storedSession?.bytes || 0),
          matchesDatabase: sessionMatchesDatabase,
        },
        demoAi: {
          accessible: authenticated && demoRole === 'ai',
          loadedFromSession: inMemoryLeads !== null,
          leadCount: inMemoryLeads?.length ?? null,
          storedLeadCount: storedLeads?.length ?? null,
          statuses: countLeadStatuses(inMemoryLeads),
          newestLead: summarizeNewestLead(inMemoryLeads),
          nextScheduledAt: nextScheduledAt(inMemoryLeads),
          pollingSafeBuild: true,
          hiddenUiFix: true,
          generationBadge: true,
          timeSimulation: true,
          mobileReplyComposer: true,
          handoffWaitSimulation: true,
          officialBrandAssets: true,
          salesKnowledgeVersion: '2026-09-11',
          pdfCatalogInSystemPrompt: true,
          deliveryYearCommitment: true,
          automaticClientReconnect: true,
          projectSelectorCount: PROJECT_CATALOG.length,
          spaziosProjectMatches: PROJECT_CATALOG.filter(({ source }) => source === 'spazios.com.ar').length,
          spaziosProjectPages: new Set(PROJECT_CATALOG.map(({ sourceUrl }) => sourceUrl).filter(Boolean)).size,
          officialProjectImages: PROJECT_CATALOG.filter(({ imageUrl }) => imageUrl).length,
          projectImageFallbacks: PROJECT_CATALOG.filter(({ imageUrl }) => !imageUrl).length,
          customProjectSelector: true,
          projectSpecificPhotos: true,
          projectChatAttachments: true,
          downPaymentPurchaseGuard: true,
          welcomeVideoFollowUp: true,
          aiVideoPersonalization: true,
          contextualVideoSelection: true,
          interpretedLeadContext: true,
          rawContextEchoGuard: true,
          videoFollowUpCount: 3,
          stableVideoPlayback: true,
          pollingPausedDuringMedia: true,
          aiTransientRetries: 3,
          compactVideoPrompt: true,
          aiRateLimitFallback: true,
          ai429ImmediateFallback: true,
          stagedVideoGeneration: true,
          videoGenerationMaxStages: 3,
          oneRequestPerVideoStage: true,
          preservesDraftIfExpansionFails: true,
          optimisticLeadMessages: true,
          localAiTypingIndicator: true,
          videoClientTimeoutSeconds: 50,
          failedReplyRemainsVisible: true,
          conditionalVideoExpansion: true,
          videoMessageMaxCharacters: 1100,
          idempotentLeadReplies: true,
          replyTimeoutSeconds: 50,
          advisorPersonalityProfiles: true,
          advisorToneOptions: 3,
          advisorEmojiOptions: 3,
          advisorParagraphOptions: 2,
          aiAreaChooser: true,
          welcomeTeamWorkspace: true,
          welcomeRetentionMetric: true,
          welcomeInternalContextNotes: true,
          welcomeContributionBasedProgress: true,
          welcomeUsdReferenceArs: config.welcomeDemo.usdReferenceArs,
          variedWelcomeChatHistories: true,
          welcomeHistoryVersion: 2,
          preservesTesterConversations: true,
          welcomeContextualVideos: true,
          welcomeVideoCount: 3,
        },
        demoWelcome: {
          accessible: authenticated && demoRole === 'ai',
          loadedFromSession: inMemoryWelcomeClients !== null,
          clientCount: inMemoryWelcomeClients?.length ?? null,
          storedClientCount: storedWelcomeClients?.length ?? null,
          retentionAverage: inMemoryWelcomeClients?.length
            ? Math.round(inMemoryWelcomeClients.reduce((sum, client) => sum + Number(client.retentionScore || 0), 0) / inMemoryWelcomeClients.length)
            : null,
          riskCounts: inMemoryWelcomeClients
            ? inMemoryWelcomeClients.reduce((counts, client) => {
              const level = String(client.riskLevel || 'unknown');
              counts[level] = Number(counts[level] || 0) + 1;
              return counts;
            }, {})
            : {},
          generatedClientCount: 20,
          independentSessionStore: true,
          searchableClientList: true,
          clientChats: true,
          retentionAiReplies: true,
          retentionTimeSimulation: true,
          idempotentClientReplies: true,
          optimisticClientMessages: true,
          personalIntervention: true,
          regenerateDemoClients: true,
        },
        warnings,
        hint: authenticated
          ? 'Copiá esta respuesta justo después de reproducir el error; no contiene claves, teléfonos ni nombres.'
          : 'Iniciá sesión, elegí Seguimiento y luego abrí /health en esta misma sesión.',
      },
    };
  } catch (error) {
    console.error('Healthcheck MySQL falló:', error);
    return {
      status: 503,
      body: {
        ok: false,
        ready: false,
        service: 'control-enrutador',
        checkedAt,
        stage: 'database-or-session',
        error: publicStartupError(error),
      },
    };
  }
}

function parseStoredSession(raw) {
  if (!raw) return null;
  try {
    return typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch {
    return null;
  }
}

function countLeadStatuses(leads) {
  if (!Array.isArray(leads)) return null;
  return leads.reduce((counts, lead) => {
    const status = String(lead?.status || 'unknown');
    counts[status] = (counts[status] || 0) + 1;
    return counts;
  }, {});
}

function summarizeNewestLead(leads) {
  if (!Array.isArray(leads) || !leads.length) return null;
  const newest = [...leads].sort((a, b) => Number(b?.createdAt || 0) - Number(a?.createdAt || 0))[0];
  return {
    id: newest?.id || null,
    status: newest?.status || null,
    messageCount: Array.isArray(newest?.messages) ? newest.messages.length : 0,
    noteCount: Array.isArray(newest?.notes) ? newest.notes.length : 0,
    createdAt: numberToIso(newest?.createdAt),
    updatedAt: numberToIso(newest?.updatedAt),
  };
}

function nextScheduledAt(leads) {
  if (!Array.isArray(leads)) return null;
  const timestamps = leads
    .filter((lead) => lead?.status === 'scheduled' && Number.isFinite(Number(lead?.nextActionAt)))
    .map((lead) => Number(lead.nextActionAt));
  return timestamps.length ? new Date(Math.min(...timestamps)).toISOString() : null;
}

function numberToIso(value) {
  const timestamp = Number(value);
  return Number.isFinite(timestamp) && timestamp > 0 ? new Date(timestamp).toISOString() : null;
}

function firstDefinedEnv(...names) {
  const value = names.map((name) => process.env[name]).find(Boolean);
  return value ? String(value).slice(0, 40) : 'unknown';
}
