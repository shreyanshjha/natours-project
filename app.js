const express = require('express');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const helmet = require('helmet');
const mongoSanitize = require('express-mongo-sanitize');
const xss = require('xss-clean');
const hpp = require('hpp');
const cookieParser = require('cookie-parser');
const cors = require('cors');
const compression = require('compression');

const AppError = require('./utils/appError');
const globalErrorHandler = require('./controllers/errorController');
const tourRouter = require('./routes/tourRoutes');
const userRouter = require('./routes/userRoutes');
const reviewRouter = require('./routes/reviewRoutes');
const bookingRouter = require('./routes/bookingRoutes');
const viewRouter = require('./routes/viewRoutes');

const path = require('path');

const app = express();

app.set('view engine', 'pug');
app.set('views', path.join(__dirname, 'views'));

app.use(cors());

// app.use(cors({
//   origin: 'https://www.natours.com'
// }));

app.options('*', cors());

// Serving static files
app.use(express.static(path.join(__dirname, 'public')));

// Set security HTTP headers
if (process.env.NODE_ENV === 'production') {
  // FULL security in production
  //app.use(helmet());
} else {
  // DEV: removed helmet
}

// 1) MIDDLEWARES
if (process.env.NODE_ENV === 'development') {
  app.use(morgan('dev'));
}

// Limit requests from same API
const limiter = rateLimit({
  max: 100,
  windowMs: 60 * 60 * 1000,
  message: 'Too many requests from this IP, please try again in an hour!'
});

app.use('/api', limiter);

// Body parser, reading data from body into req.body
app.use(express.json( {limit: '10kb'} ));
app.use(express.urlencoded({ extended: true, limit: '10kb' }));
app.use(cookieParser());

// Block browser-origin cross-site mutations, especially cookie-authenticated requests.
// APP_ORIGIN must be the externally visible origin when deployed behind a proxy.
app.use((req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const expected = process.env.APP_ORIGIN || 'http://localhost:3000';
  const origin = req.get('origin');
  const referer = req.get('referer');
  const bearer = /^Bearer\s+\S+$/i.test(req.get('authorization') || '');
  if (bearer && !req.cookies.jwt) return next();
  let supplied;
  try {
    supplied = origin || (referer && new URL(referer).origin);
    if (supplied && new URL(supplied).origin !== new URL(expected).origin) {
      return next(new AppError('Cross-origin request rejected.', 403));
    }
  } catch (err) {
    return next(new AppError('Invalid request origin.', 403));
  }
  if (req.cookies.jwt && !supplied) {
    return next(new AppError('Request origin required.', 403));
  }
  next();
});

// Data sanitization against NoSQL query injection
app.use(mongoSanitize());

// Data sanitization against XSS
app.use(xss());

// Prevent parameter pollution
app.use(hpp({
    whitelist: [
        'duration',
        'ratingsQuantity',
        'ratingsAverage',
        'maxGroupSize',
        'difficulty',
        'price'
    ]
}));



// app.use((req, res, next) => {
//     console.log('Hello from the middleware 👋');
//     next();
// });
app.use(compression());
app.use((req, res, next) => {
  req.requestTime = new Date().toISOString();
  //console.log(req.cookies);
  next();
});

// 2) ROUTES
app.use('/', viewRouter);
app.use('/api/v1/tours', tourRouter);
app.use('/api/v1/users', userRouter);
app.use('/api/v1/reviews', reviewRouter);
app.use('/api/v1/booking', bookingRouter);

app.all('*', (req, res, next) => {
  // const err = new Error(`Can't find ${req.originalUrl} on this server!`);
  // err.status = 'fail';
  // err.statusCode = 404;
  next(new AppError(`Can't find ${req.originalUrl} on this server!`, 404));
});

app.use(globalErrorHandler);
module.exports = app;
