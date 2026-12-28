const crypto = require('crypto');
const util = require('util');
const jwt = require('jsonwebtoken');
const User = require('./../models/userModel');
const catchAsync = require('./../utils/catchAsync');
const AppError = require('./../utils/appError');
const Email = require('./../utils/email');


function signToken(id) {
    return jwt.sign({id: id}, process.env.JWT_SECRET, {
            expiresIn: process.env.JWT_EXPIRES_IN 
        });
}

function createSendToken(user, statusCode, res) {
    const token = signToken(user._id);

    const cookieOptions = {
        expires: new Date(Date.now() + process.env.JWT_COOKIE_EXPIRES_IN * 24 * 60 * 60 * 1000),
        httpOnly: true,
        sameSite: 'lax'
    };

    if(process.env.NODE_ENV === 'production') {
        cookieOptions.secure = true;
    }

    res.cookie('jwt', token, cookieOptions);

    // Remove password from output
    user.password = undefined;

    res.status(statusCode).json({
        status: 'success',
        token,
        data: {
            user: user
        }
    });
}

exports.signup = catchAsync(async (req, res, next) => {
    const newUser = await User.create({
        name: req.body.name,
        email: req.body.email,
        password: req.body.password,
        passwordConfirm: req.body.passwordConfirm,
        role: 'user',
    });

    const url = new URL('/me', process.env.APP_ORIGIN || 'http://localhost:3000').href;
    await new Email(newUser, url).sendWelcome();

    createSendToken(newUser, 201, res);
});

exports.login = catchAsync(async (req, res, next) => {
    const { email, password } = req.body;

    // 1) Check if email and password exist
    if(!email || !password) {
        return next(new AppError('Please provide email and password!', 400));
    }

    // 2) Check if user exists && password is correct
    const user = await User.findOne({ email }).select('+password');

    if(!user || !(await user.correctPassword(password, user.password))) {
        return next(new AppError('Incorrect email or password', 401));
    }

    // 3) If everything is ok, send token to client 
    createSendToken(user, 200, res);
});

exports.logout = (req, res) => {
    res.cookie('jwt', 'loggedout', {
        expires: new Date(Date.now() + 10 * 1000),
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production'
    });
    res.status(200).json({ status: 'success' });
}

exports.protect = catchAsync(async (req, res, next) => {
    //1) Getting token and check if it exists
    let token;
    if(req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
        token = req.headers.authorization.split(' ')[1];
    } else if (req.cookies.jwt) {
        token = req.cookies.jwt;
    }
    if(!token) {
        return next(new AppError('You are not logged in! Please log in to get access.', 401));
    }

    //2) Verification token
    const decoded = await util.promisify(jwt.verify)(token, process.env.JWT_SECRET);

    //3) Check if user still exists
    let currentUser;
    try {
        currentUser = await User.findById(decoded.id);
    } catch (err) {
        return next(new AppError('Invalid token: user id is malformed.', 401));
    }
    if(!currentUser) {
        return next(new AppError('The user belonging to this token does no longer exist.', 401));
    }

    //4) Check if user changed password after the token was issued
    if(currentUser.changedPasswordAfter(decoded.iat)) {
        return next(new AppError('User recently changed password! Please log in again.', 401));
    }

    // GRANT ACCESS TO PROTECTED ROUTE
    req.user = currentUser;
    res.locals.user = currentUser;
    next();
});

// Only for rendered pages, no errors!
exports.isLoggedIn = async (req, res, next) => {
    //1) Getting token and check if it exists
    if (req.cookies.jwt) {
        try {
            //2) Verification token
            const decoded = await util.promisify(jwt.verify)(req.cookies.jwt, process.env.JWT_SECRET);

            //3) Check if user still exists
            let currentUser;
            try {
                currentUser = await User.findById(decoded.id);
            } catch (err) {
                return next();
            }
            if (!currentUser) {
                return next();
            }

            //4) Check if user changed password after the token was issued
            if (currentUser.changedPasswordAfter(decoded.iat)) {
                return next();
            }

            // THERE IS A LOGGED IN USER
            res.locals.user = currentUser;
            req.user = currentUser;
            return next();
        } catch (err) {
            return next();
        }
    }
    next();
};

exports.restrictTo = (...roles) => {
    return (req, res, next) => {
        // roles is an array for eg:- ['admin', 'lead-guide']. role='user'
        if(!roles.includes(req.user.role)) {
            return next(new AppError('You do not have permission to perform this action', 403));
        }
        next();
    }
}

exports.forgotPassword = catchAsync( async(req, res, next) => {
    // 1) Get user based on POSTed email
    const user = await User.findOne({ email: req.body.email});
    if(!user) {
        return next(new AppError('There is no user with email address.', 404));
    }
    // 2) Generate the random reset token

    const resetToken = user.createPasswordResetToken();
    await user.save({ validateBeforeSave: false });

    // 3) Send it to user's email
    try {
        const resetURL = new URL(`/api/v1/users/resetPassword/${resetToken}`, process.env.APP_ORIGIN || 'http://localhost:3000').href;
        await new Email(user, resetURL).sendPasswordReset();
    
        res.status(200).json({
            status: 'success',
            message: 'Token sent to email!'
        });
    } catch (err) {
        user.passwordResetToken = undefined;
        user.passwordResetExpires = undefined;
        await user.save({ validateBeforeSave: false });

        return next(new AppError('There was an error sending the email. Try again later!'), 500);
    }
});

exports.resetPassword = catchAsync(async (req, res, next) => {

    // 1) Get user based on the token
    const hashedToken = crypto.createHash('sha256').update(req.params.token).digest('hex');
    const user = await User.findOne({
        passwordResetToken: hashedToken, 
        passwordResetExpires: { $gt: Date.now()}
    });

    // 2) If token has not expired, and there is user, set the new password
    if(!user) {
        return next(new AppError('Token is invalid or has expired', 400));
    }
    user.password = req.body.password;
    user.passwordConfirm = req.body.passwordConfirm;
    user.passwordResetExpires = undefined;
    user.passwordResetToken = undefined;
    await user.save();
    
    // 3) Update changedPasswordAt property for the user
    // This is done in userModel pre save middleware
    // Code:-
    // userSchema.pre('save', function(next){
    //     if(!this.isModified('password') || this.isNew) return next();

    //     this.passwordChangedAt = Date.now() - 1000; // sometimes saving to DB is slower than issuing token, so subtract 1 sec
    //     next();
    // });

    // 4) Log the user in, send JWT
    createSendToken(user, 200, res);

});

exports.updatePassword = catchAsync(async (req, res, next) => {
    // 1) Get user from collection
    // We explicitly include the `password` field here because in the User schema
    // the `password` property is configured with `select: false`. That means
    // Mongoose excludes it from query results by default for safety so we don't
    // accidentally send hashed passwords to clients. However, we need the hashed
    // password here to verify the user's current password (using
    // `user.correctPassword`). `.select('+password')` overrides the schema-level
    // exclusion and includes the hashed password in this query result.
    // Note: Do NOT send this password back to the client — clear it before sending
    // a response (e.g. `user.password = undefined`) or ensure your response
    // transform hides it.
    const user = await User.findById(req.user.id).select('+password');

    // 2) Check if POSTed current password is correct
    if(!(await user.correctPassword(req.body.passwordCurrent, user.password))) {
        return next(new AppError('Your current password is wrong.', 401));
    }

    // 3) If so, update password
    user.password = req.body.password;
    user.passwordConfirm = req.body.passwordConfirm;
    await user.save();
    // User.findByIdAndUpdate will NOT work as intended!

    // 4) Log user in, send JWT
    createSendToken(user, 200, res);

});