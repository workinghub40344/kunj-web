const mongoose = require('mongoose');
const admin = require('../config/firebaseAdmin');
const User = require('../models/userModel');
const Order = require('../models/orderModel');
const generateToken = require('../utils/generateTokens');

exports.googleLogin = async (req, res) => {
  const { token } = req.body;

  if (!token) {
    return res.status(400).json({ message: 'Firebase token is required' });
  }

  try {
    const decodedToken = await admin.auth().verifyIdToken(token);
    const { name, email, picture } = decodedToken;

    let user = await User.findOne({ email });

    if (user) {
      if (user.name !== name || user.profilePicture !== picture) {
        user.name = name;
        user.profilePicture = picture;
        await user.save();
      }
    } else {
      user = new User({
        name,
        email,
        profilePicture: picture,
      });
      await user.save();
    }

    res.json({
      _id: user._id,
      name: user.name,
      email: user.email,
      profilePicture: user.profilePicture,
      isAdmin: user.isAdmin,
      phone: user.phone,
      token: generateToken(user._id, 'user'),
    });

  } catch (error) {
    console.error('Backend Google login error:', error);
    res.status(401).json({ message: 'Authentication failed' });
  }
};

exports.getAllUsers = async (req, res) => {
    try {
        const users = await User.find({})
          .select("-password -__v")
          .sort({ createdAt: -1 })
          .lean();
        res.json(users);
    } catch (error) {
        console.error("Error fetching users:", error);
        res.status(500).json({ message: "Error fetching users" });
    }
};

exports.deleteUser = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid user ID' });
        }
        const user = await User.findById(req.params.id);
        if (user) {
            await Order.deleteMany({ user: user._id });
            await user.deleteOne();
            res.json({ message: 'User removed' });
        } else {
            res.status(404).json({ message: 'User not found' });
        }
    } catch (error) {
        console.error("Error deleting user:", error);
        res.status(500).json({ message: "Error deleting user" });
    }
};