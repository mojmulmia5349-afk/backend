const express = require('express');
const cors = require('cors');
const axios = require('axios');
const mongoose = require('mongoose');
require('dotenv').config(); // .env ফাইল থেকে তথ্য লোড করার জন্য

const app = express();
app.use(cors());
app.use(express.json());

// --- Database Connection ---
// এখন সংবেদনশীল তথ্য .env ফাইল থেকে লোড হবে
const MONGO_URI = process.env.MONGO_URI; 

mongoose.connect(MONGO_URI)
    .then(() => console.log('MongoDB connected successfully!'))
    .catch(err => console.error('MongoDB connection error:', err));

// --- Database Schema and Model ---
const userSchema = new mongoose.Schema({
    telegramId: { type: String, required: true, unique: true },
    firstName: String,
    mainBalance: { type: Number, default: 0 },
    driveBalance: { type: Number, default: 0 },
});
const User = mongoose.model('User', userSchema);


// --- Configuration from Environment Variables ---
// এই তথ্যগুলোও এখন .env ফাইল থেকে লোড হবে
const RECHARGE_API_CONFIG = {
    baseURL: 'http://118.179.129.98/myportal/api/rechargeapi/recharge_api_thirdparty.php',
    access_id: process.env.API_USERNAME,
    api_key: process.env.API_KEY,
};


// --- Helper Functions ---
/**
 * ECARE API ব্যবহার করে মোবাইল রিচার্জ করার ফাংশন
 */
async function executeRecharge(number, amount, operator, numberType = '1') {
    const refid = `TEL-${Date.now()}`;

    const operatorMap = {
        gp: '7',
        robi: '8',
        bl: '4',
        airtel: '6',
        teletalk: '5'
    };
    const operatorCode = operatorMap[operator.toLowerCase()];

    if (!operatorCode) {
        return { success: false, message: "Invalid operator." };
    }

    const params = new URLSearchParams({
        access_id: RECHARGE_API_CONFIG.access_id,
        api_key: RECHARGE_API_CONFIG.api_key,
        service: 'MRC',
        operator: operatorCode,
        number_type: numberType,
        number: number,
        amount: amount,
        refid: refid
    });

    const apiURL = `${RECHARGE_API_CONFIG.baseURL}?${params.toString()}`;
    console.log(`Requesting URL: ${apiURL}`);

    try {
        const response = await axios.get(apiURL);
        const data = response.data;
        console.log('API Response:', data);

        if (data.STATUS === 'OK' && data.RECHARGE_STATUS === 'RECEIVED') {
            return {
                success: true,
                message: data.MESSAGE || "Recharge request received.",
                transactionId: data.TRXID,
                refId: refid
            };
        } else {
            return {
                success: false,
                message: data.MESSAGE || `Failed: ${data.RECHARGE_STATUS || data.STATUS}`
            };
        }
    } catch (error) {
        console.error("API Call Error:", error.message);
        return {
            success: false,
            message: "Could not connect to recharge server."
        };
    }
}


// --- API Endpoints for User Mini App ---

// ব্যবহারকারীর তথ্য ও ব্যালেন্স পাওয়ার জন্য
app.get('/api/user/profile/:telegramId', async (req, res) => {
    try {
        const { telegramId } = req.params;
        let user = await User.findOne({ telegramId: telegramId });

        if (!user) {
            user = new User({ telegramId: telegramId, firstName: "New User" });
            await user.save();
        }
        res.json({ success: true, data: user });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Server error' });
    }
});


// মোবাইল রিচার্জ করার জন্য
app.post('/api/recharge', async (req, res) => {
    const { number, amount, operator, telegramId } = req.body;
    
    try {
        const user = await User.findOne({ telegramId: telegramId });
        if (!user) {
            return res.status(404).json({ success: false, message: "User not found." });
        }

        if (user.mainBalance < amount) {
            return res.status(400).json({ success: false, message: "Insufficient main balance." });
        }

        const result = await executeRecharge(number, amount, operator);

        if (result.success) {
            user.mainBalance -= parseFloat(amount);
            await user.save();
            // To-Do: লেনদেনের হিস্টরি সেভ করতে হবে
            res.status(200).json(result);
        } else {
            res.status(400).json(result);
        }

    } catch (error) {
        res.status(500).json({ success: false, message: "Server error during recharge." });
    }
});


// --- Server Start ---
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
});
