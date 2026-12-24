const Order = require('../../../models/order')
const moment = require('moment')
const stripe = require('stripe')(process.env.STRIPE_PRIVATE_KEY)
function orderController () {
    return {
        store(req, res) {
            // Validate request
            const { phone, address, stripeToken, paymentType } = req.body
            if(!phone || !address) {
                return res.status(422).json({ message : 'All fields are required' });
            }

            if (!req.session.cart || !req.session.cart.totalQty) {
                return res.status(422).json({ message: 'Your cart is empty' })
            }

            const order = new Order({
                customerId: req.user._id,
                items: req.session.cart.items,
                phone,
                address
            })
            order.save().then(result => {
                Order.populate(result, { path: 'customerId' }, (err, placedOrder) => {
                    if (err || !placedOrder) {
                        delete req.session.cart
                        return res.status(500).json({ message: 'Order saved. Check your orders before retrying.' })
                    }
                    const finish = (saved, message) => {
                        delete req.session.cart
                        req.app.get('eventEmitter').emit('orderPlaced', saved)
                        return res.json({ message })
                    }

                    // Stripe payment
                    if(paymentType === 'card') {
                        stripe.charges.create({
                            amount: req.session.cart.totalPrice  * 100,
                            source: stripeToken,
                            currency: 'inr',
                            description: `Pizza order: ${placedOrder._id}`
                        }).then(() => {
                            placedOrder.paymentStatus = true
                            placedOrder.paymentType = paymentType
                            placedOrder.save().then((ord) => {
                                return finish(ord, 'Payment successful, Order placed successfully')
                            }).catch(() => {
                                delete req.session.cart
                                return res.status(500).json({ message: 'Payment received. Contact support before retrying.' })
                            })

                        }, () => {
                            return finish(placedOrder, 'Order placed but payment failed. You can pay at delivery time')
                        })
                    } else {
                        return finish(placedOrder, 'Order placed successfully')
                    }
                })
            }).catch(err => {
                return res.status(500).json({ message : 'Something went wrong' });
            })
        },
        async index(req, res) {
            const orders = await Order.find({ customerId: req.user._id },
                null,
                { sort: { 'createdAt': -1 } } )
            res.header('Cache-Control', 'no-store')
            res.render('customers/orders', { orders: orders, moment: moment })
        },
        async show(req, res) {
            const order = await Order.findById(req.params.id)
            // Authorize user
            if(req.user._id.toString() === order.customerId.toString()) {
                return res.render('customers/singleOrder', { order })
            }
            return  res.redirect('/')
        }
    }
}

module.exports = orderController