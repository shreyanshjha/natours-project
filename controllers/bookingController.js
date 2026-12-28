const Booking = require('./../models/bookingModel');
const Tour = require('./../models/tourModel');
const APIFeatures = require('./../utils/apiFeatures');
const catchAsync = require('../utils/catchAsync');
const AppError = require('../utils/appError');
const factory = require('./handlerFactory');

// Do not accept payments until signed webhook verification and idempotent fulfillment are implemented.
exports.getCheckoutSession = (req, res, next) => next(new AppError('Checkout is temporarily unavailable.', 503));

// Booking creation from unsigned query parameters is intentionally disabled.
// A verified Stripe webhook must create paid bookings.
exports.createBookingCheckout = (req, res, next) => next();

exports.createBooking = factory.createOne(Booking);
exports.getBooking = factory.getOne(Booking);
exports.getAllBookings = factory.getAll(Booking);
exports.updateBooking = factory.updateOne(Booking);
exports.deleteBooking = factory.deleteOne(Booking);