# ১. প্রয়োজনীয় প্যাকেজ ইনস্টল
!pm2 delete all 2>/dev/null
!npm install -g pm2
!npm install grammy @whiskeysockets/baileys pino qrcode node-fetch@2

# ২. server.js ফাইলে ব্যান/আনব্যান ফিচার সহ কোড
js_code = """
const { Bot, InlineKeyboard, InputFile } = require("grammy");
const { makeWASocket, useMultiFileAuthState, DisconnectReason, delay } = require("@whiskeysockets/baileys");
const pino = require("pino");
const QRCode = require("qrcode");
const fs = require("fs");
const fetch = require("node-fetch");

const BOT_TOKEN = "8815657009:AAE9grq2h-vVtl4BIDJLx9CjpqQfAcU6viA";
const bot = new Bot(BOT_TOKEN);
const CHANNEL_USERNAME = "@airdrop_huntersbd2025";
const OWNER_USERNAME = "@MD_ARIFUL_BD";
const ADMIN_ID = 8116543888; // ⚠️ আপনার আসল টেলিগ্রাম ইউজার আইডি দিয়ে রিপ্লেস করে নিতে পারেন (প্রয়োজন হলে)

const userSessions = {};

// 🚫 ব্যান ফাইল লোড ও সেভ
const BAN_FILE = "banned_users.json";
let bannedUsers = [];

if (fs.existsSync(BAN_FILE)) {
    try {
        bannedUsers = JSON.parse(fs.readFileSync(BAN_FILE, "utf-8"));
    } catch (e) {
        bannedUsers = [];
    }
}

function saveBannedUsers() {
    fs.writeFileSync(BAN_FILE, JSON.stringify(bannedUsers, null, 2));
}

// সাবস্ক্রিপশন চেক
async function checkSubscription(userId) {
    try {
        const member = await bot.api.getChatMember(CHANNEL_USERNAME, userId);
        return ["creator", "administrator", "member"].includes(member.status);
    } catch (error) {
        return false;
    }
}

// প্রোগ্রেস বার ফাংশন
function getProgressBar(percent) {
    const totalBlocks = 12;
    const filledBlocks = Math.round((percent / 100) * totalBlocks);
    const emptyBlocks = totalBlocks - filledBlocks;
    return "█".repeat(filledBlocks) + "░".repeat(emptyBlocks);
}

// হোয়াটসঅ্যাপ কানেকশন
async function connectToWhatsApp(chatId, mode = "pairing", phoneNumber = null) {
    if (userSessions[chatId] && userSessions[chatId].isWaConnected) return;

    if (!userSessions[chatId]) {
        userSessions[chatId] = { sock: null, isWaConnected: false, msgSent: false, awaitingPhoneNumber: false };
    }

    const { state, saveCreds } = await useMultiFileAuthState(`auth_info_${chatId}`);

    const sock = makeWASocket({
        auth: state,
        logger: pino({ level: 'silent' }),
        browser: ["Android", "Chrome", "120.0.0.0"],
        printQRInTerminal: false,
        syncFullHistory: false,
        connectTimeoutMs: 60000
    });

    userSessions[chatId].sock = sock;
    sock.ev.on('creds.update', saveCreds);

    if (mode === "pairing" && phoneNumber && !sock.authState.creds.registered) {
        await delay(4000);
        try {
            let cleanedNumber = phoneNumber.replace(/\\D/g, "");
            let pairingCode = await sock.requestPairingCode(cleanedNumber);
            let formattedCode = pairingCode?.match(/.{1,4}/g)?.join("-") || pairingCode;
            
            await bot.api.sendMessage(chatId, 
                `🔑 𝐀𝐏𝐏𝐋𝐘 𝐏𝐀𝐈𝐑𝐈𝐍𝐆 𝐂𝐎𝐃𝐄: \`${formattedCode}\`\\n\\n` +
                `১. আপনার মোবাইলে WhatsApp খুলুন।\\n` +
                `২. Settings > Linked Devices > Link a Device এ যান।\\n` +
                `৩. Link with phone number instead - এ চেপে কোডটি বসান।`,
                { parse_mode: "Markdown" }
            );
        } catch (err) {
            console.error("Pairing Error:", err);
            await bot.api.sendMessage(chatId, "❌ পেয়ারিং কোড তৈরি করা যায়নি। ১ মিনিট পর আবার চেষ্টা করুন অথবা QR Code ব্যবহার করুন।");
        }
    }

    sock.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect, qr } = update;

        if (qr && mode === "qr" && !userSessions[chatId].isWaConnected) {
            try {
                const qrPath = `qrcode_${chatId}.png`;
                await QRCode.toFile(qrPath, qr);
                await bot.api.sendPhoto(chatId, new InputFile(qrPath), {
                    caption: "📸 𝐒𝐂𝐀𝐍 𝐐𝐑 𝐂𝐎𝐃𝐄\\n\\nWhatsApp > Linked Devices থেকে স্ক্যান করুন।"
                });
                if (fs.existsSync(qrPath)) fs.unlinkSync(qrPath);
            } catch (err) {}
        }

        if (connection === 'close') {
            const shouldReconnect = (lastDisconnect?.error)?.output?.statusCode !== DisconnectReason.loggedOut;
            userSessions[chatId].isWaConnected = false;

            if (shouldReconnect) {
                setTimeout(() => connectToWhatsApp(chatId, mode), 3000);
            } else {
                delete userSessions[chatId];
                try { fs.rmSync(`auth_info_${chatId}`, { recursive: true, force: true }); } catch (e) {}
            }
        } else if (connection === 'open') {
            userSessions[chatId].isWaConnected = true;
            userSessions[chatId].awaitingPhoneNumber = false;

            if (!userSessions[chatId].msgSent) {
                await bot.api.sendMessage(chatId, "✅ 𝐖𝐇𝐀𝐓𝐒𝐀𝐏𝐏 𝐂𝐎𝐍𝐍𝐄𝐂𝐓𝐄𝐃 𝐒𝐔𝐂𝐂𝐄𝐒𝐒𝐅𝐔𝐋𝐋𝐘!\\n\\nএখন নম্বর বা ফাইল পাঠাতে পারেন।", { reply_markup: menu });
                userSessions[chatId].msgSent = true;
            }
        }
    });
}

function restoreExistingSessions() {
    try {
        const files = fs.readdirSync("./");
        files.forEach(file => {
            if (file.startsWith("auth_info_")) {
                const chatId = file.replace("auth_info_", "");
                console.log(`🔄 Restoring saved session for chatId: ${chatId}`);
                connectToWhatsApp(chatId, "auto");
            }
        });
    } catch (err) {
        console.error("Session restore error:", err);
    }
}

const menu = {
    keyboard: [
        [{ text: "🔑 Link via Pairing Code" }, { text: "📱 Link via QR Code" }],
        [{ text: "🔍 Start Checking" }, { text: "⚙️ Check My Connection" }],
        [{ text: "📖 Rules / How to use" }, { text: "👨‍💻 Admin / Support" }]
    ],
    resize_keyboard: true
};

const getVerifyKeyboard = () => {
    return new InlineKeyboard()
        .url("📢 আমাদের চ্যানেলে জয়েন করুন", `https://t.me/${CHANNEL_USERNAME.replace('@', '')}`).row()
        .text("✅ ভেরিফাই (Verify) করুন", "verify_sub");
}

// 👑 ADMIN COMMANDS FOR BAN / UNBAN
bot.command("ban", async (ctx) => {
    const userId = ctx.from.id;
    if (userId !== ADMIN_ID && ctx.from.username !== OWNER_USERNAME.replace("@", "")) {
        return ctx.reply("❌ আপনি এডমিন নন!");
    }

    const args = ctx.message.text.split(" ");
    if (args.length < 2) return ctx.reply("⚠️ ফরম্যাট: `/ban <USER_ID>`\\nউদাহরণ: `/ban 123456789`", { parse_mode: "Markdown" });

    const targetId = parseInt(args[1]);
    if (isNaN(targetId)) return ctx.reply("❌ সঠিক ইউজারের Telegram ID দিন।");

    if (!bannedUsers.includes(targetId)) {
        bannedUsers.push(targetId);
        saveBannedUsers();
        return ctx.reply(`✅ ইউজার \`${targetId}\` কে সফলভাবে BAN করা হয়েছে।`, { parse_mode: "Markdown" });
    } else {
        return ctx.reply("⚠️ এই ইউজার অলরেডি ব্যান করা আছে।");
    }
});

bot.command("unban", async (ctx) => {
    const userId = ctx.from.id;
    if (userId !== ADMIN_ID && ctx.from.username !== OWNER_USERNAME.replace("@", "")) {
        return ctx.reply("❌ আপনি এডমিন নন!");
    }

    const args = ctx.message.text.split(" ");
    if (args.length < 2) return ctx.reply("⚠️ ফরম্যাট: `/unban <USER_ID>`\\nউদাহরণ: `/unban 123456789`", { parse_mode: "Markdown" });

    const targetId = parseInt(args[1]);
    if (isNaN(targetId)) return ctx.reply("❌ সঠিক ইউজারের Telegram ID দিন।");

    if (bannedUsers.includes(targetId)) {
        bannedUsers = bannedUsers.filter(id => id !== targetId);
        saveBannedUsers();
        return ctx.reply(`✅ ইউজার \`${targetId}\` কে সফলভাবে UNBAN করা হয়েছে।`, { parse_mode: "Markdown" });
    } else {
        return ctx.reply("⚠️ এই ইউজার ব্যান তালিকায় নেই।");
    }
});

bot.command("banlist", async (ctx) => {
    const userId = ctx.from.id;
    if (userId !== ADMIN_ID && ctx.from.username !== OWNER_USERNAME.replace("@", "")) {
        return ctx.reply("❌ আপনি এডমিন নন!");
    }

    if (bannedUsers.length === 0) {
        return ctx.reply("🎉 বর্তমানে কোনো ব্যান হওয়া ইউজার নেই।");
    }

    let msg = "🚫 *BANNED USERS LIST:*\\n\\n";
    bannedUsers.forEach((id, index) => {
        msg += `${index + 1}. \`${id}\`\\n`;
    });

    await ctx.reply(msg, { parse_mode: "Markdown" });
});

// START COMMAND
bot.command("start", async (ctx) => {
    const userId = ctx.from.id;

    if (bannedUsers.includes(userId)) {
        return ctx.reply("❌ আপনি এই বট ব্যবহারে ব্যান করা হয়েছেন। এডমিনের সাথে যোগাযোগ করুন।");
    }

    const isSubscribed = await checkSubscription(userId);

    if (!isSubscribed) {
        await ctx.reply(`👑 𝐕𝐀𝐋𝐈𝐃𝐀𝐓𝐎𝐑 𝐁𝐎𝐓 👑\\n\\nব্যবহার করতে আমাদের চ্যানেলে জয়েন করে ভেরিফাই করুন।`, { reply_markup: getVerifyKeyboard() });
        return;
    }

    await ctx.reply(`⚡ 𝐖𝐇𝐀𝐓𝐒𝐀𝐏𝐏 𝐕𝐀𝐋𝐈𝐃𝐀𝐓𝐎𝐑 𝐏𝐑𝐎 ⚡\\n\\nনিচের যেকোনো বাটন চেপে হোয়াটসঅ্যাপ কানেক্ট করুন।`, { reply_markup: menu });
});

bot.callbackQuery("verify_sub", async (ctx) => {
    const userId = ctx.from.id;

    if (bannedUsers.includes(userId)) {
        return ctx.answerCallbackQuery({ text: "❌ আপনি এই বটে ব্যান অবস্থায় আছেন!", show_alert: true });
    }

    const isSubscribed = await checkSubscription(userId);

    if (isSubscribed) {
        await ctx.answerCallbackQuery({ text: "✅ ভেরিফিকেশন সফল হয়েছে! আপনাকে স্বাগতম।", show_alert: true });
        try { await ctx.deleteMessage(); } catch (e) {}
        await ctx.reply(`⚡ 𝐖𝐇𝐀𝐓𝐒𝐀𝐏𝐏 𝐕𝐀𝐋𝐈𝐃𝐀𝐓𝐎𝐑 𝐏𝐑𝐎 ⚡\\n\\nনিচের যেকোনো বাটন চেপে হোয়াটসঅ্যাপ কানেক্ট করুন।`, { reply_markup: menu });
    } else {
        await ctx.answerCallbackQuery({ 
            text: "❌ আপনি এখনও চ্যানেলে জয়েন করেননি! অনুগ্রহ করে আগে চ্যানেলে জয়েন করুন, তারপর ভেরিফাই বাটনে চাপ দিন।", 
            show_alert: true 
        });
    }
});

// 🔥 ফাইল হ্যান্ডলার
bot.on("message:document", async (ctx) => {
    const chatId = ctx.chat.id;
    const userId = ctx.from.id;

    if (bannedUsers.includes(userId)) {
        return ctx.reply("❌ আপনি এই বট ব্যবহারে ব্যান করা হয়েছেন।");
    }

    const isSubscribed = await checkSubscription(userId);
    if (!isSubscribed) {
        await ctx.reply(`⚠️ চ্যানেলে জয়েন না করলে বট ব্যবহার করা যাবে না।`, { reply_markup: getVerifyKeyboard() });
        return;
    }

    const isConnected = userSessions[chatId] ? userSessions[chatId].isWaConnected : false;
    if (!isConnected) return ctx.reply("⚠️ আগে আপনার হোয়াটসঅ্যাপ লিঙ্ক করুন।");

    const doc = ctx.message.document;
    if (!doc.file_name.endsWith(".txt")) {
        return ctx.reply("❌ অনুগ্রহ করে শুধু মাত্র .txt ফরম্যাটের ফাইল আপলোড করুন।");
    }

    const statusMsg = await ctx.reply("📂 𝐅𝐈𝐋𝐄 𝐀𝐍𝐀𝐋𝐘𝐙𝐈𝐍𝐆...");

    try {
        const file = await ctx.getFile();
        const fileUrl = `https://api.telegram.org/file/bot${BOT_TOKEN}/${file.file_path}`;
        
        const res = await fetch(fileUrl);
        const textContent = await res.text();

        const rawLines = textContent.split(/\\r?\\n/);
        let numbers = [];
        
        for (let line of rawLines) {
            let clean = line.replace(/\\D/g, "");
            if (clean.length >= 10 && clean.length <= 15) {
                numbers.push(clean);
            }
        }

        numbers = [...new Set(numbers)];

        if (numbers.length === 0) {
            return ctx.api.editMessageText(chatId, statusMsg.message_id, "❌ ফাইলের ভেতরে কোনো সঠিক ফোন নম্বর পাওয়া যায়নি।");
        }

        let total = numbers.length;
        let activeNumbers = [];
        let inactiveNumbers = [];
        const currentSock = userSessions[chatId].sock;

        const startTime = Date.now();
        let checkedCount = 0;

        for (let num of numbers) {
            try {
                const [result] = await currentSock.onWhatsApp(num);
                if (result && result.exists) {
                    activeNumbers.push("+" + result.jid.split("@")[0]);
                } else {
                    inactiveNumbers.push("+" + num);
                }
            } catch (err) {
                inactiveNumbers.push("+" + num);
            }

            checkedCount++;
            
            if (checkedCount % 100 === 0 || checkedCount === total) {
                let percent = Math.round((checkedCount / total) * 100);
                let bar = getProgressBar(percent);
                let hackingText = `╔═════════════════════════════╗\\n` +
                                  `║  ⚙️  SYSTEM CHECKING...      ║\\n` +
                                  `╠═════════════════════════════╣\\n` +
                                  `║ 📊 Progress : ${percent}%\\n` +
                                  `║ ⏳ Status   : [${bar}]\\n` +
                                  `║ 🔢 Checked  : ${checkedCount} / ${total}\\n` +
                                  `╚═════════════════════════════╝`;

                try {
                    await ctx.api.editMessageText(chatId, statusMsg.message_id, hackingText);
                } catch(e) {}
            }

            await delay(10);
        }

        const endTime = Date.now();
        const timeTakenSeconds = ((endTime - startTime) / 1000).toFixed(2);

        const activePath = `Active_Unfresh_${chatId}.txt`;
        const inactivePath = `Inactive_Fresh_${chatId}.txt`;

        fs.writeFileSync(activePath, activeNumbers.join("\\n"));
        fs.writeFileSync(inactivePath, inactiveNumbers.join("\\n"));

        await ctx.replyWithDocument(new InputFile(activePath), {
            caption: `🔴 𝐔𝐍𝐅𝐑𝐄𝐒𝐇 (𝐀𝐂𝐓𝐈𝐕𝐄) 𝐍𝐔𝐌𝐁𝐄𝐑𝐒\\nমোট: ${activeNumbers.length} টি`
        });

        await ctx.replyWithDocument(new InputFile(inactivePath), {
            caption: `🟢 𝐅𝐑𝐄𝐒𝐇 (𝐈𝐍𝐀𝐂𝐓𝐈𝐕𝐄) 𝐍𝐔𝐌𝐁𝐄𝐑𝐒\\nমোট: ${inactiveNumbers.length} টি`
        });

        const freshPercent = ((inactiveNumbers.length / total) * 100).toFixed(1);
        const unfreshPercent = ((activeNumbers.length / total) * 100).toFixed(1);

        const ownerClean = OWNER_USERNAME.replace("@", "");
        let summaryMsg = `┌─────────────────────────────┐\\n` +
                         `│   👑 SAJIB WH CHECKER PRO 👑 \\n` +
                         `├─────────────────────────────┤\\n` +
                         `│ 📊 Status   : Completed ✅\\n` +
                         `│ ⚡ Speed    : Ultra Fast\\n` +
                         `│ ⏱️ Time     : ${timeTakenSeconds}s\\n` +
                         `├─────────────────────────────┤\\n` +
                         `│ 📦 Total    : ${total.toLocaleString()}\\n` +
                         `│ 🟢 Fresh    : ${inactiveNumbers.length.toLocaleString()} [${freshPercent}%]\\n` +
                         `│ 🔴 Unfresh  : ${activeNumbers.length.toLocaleString()} [${unfreshPercent}%]\\n` +
                         `├─────────────────────────────┤\\n` +
                         `│ 👨‍💻 Owner   : [${OWNER_USERNAME}](https://t.me/${ownerClean})\\n` +
                         `└─────────────────────────────┘`;

        await ctx.reply(summaryMsg, { reply_markup: menu, parse_mode: "Markdown", link_preview_options: { is_disabled: true } });

        if (fs.existsSync(activePath)) fs.unlinkSync(activePath);
        if (fs.existsSync(inactivePath)) fs.unlinkSync(inactivePath);

    } catch (err) {
        console.error(err);
        await ctx.reply("❌ ফাইল প্রসেস করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।");
    }
});

// টেক্সট মেসেজ হ্যান্ডলার
bot.on("message:text", async (ctx) => {
    const chatId = ctx.chat.id;
    const userId = ctx.from.id;
    const text = ctx.message.text.trim();

    if (bannedUsers.includes(userId)) {
        return ctx.reply("❌ আপনি এই বট ব্যবহারে ব্যান করা হয়েছেন।");
    }

    const isSubscribed = await checkSubscription(userId);
    if (!isSubscribed) {
        await ctx.reply(`⚠️ চ্যানেলে জয়েন না করলে বট ব্যবহার করা যাবে না।`, { reply_markup: getVerifyKeyboard() });
        return;
    }

    const isConnected = userSessions[chatId] ? userSessions[chatId].isWaConnected : false;

    const ownerClean = OWNER_USERNAME.replace("@", "");

    if (text === "👨‍💻 Admin / Support") {
        return ctx.reply(`👨‍💻 𝐀𝐃𝐌𝐈𝐍 𝐒𝐔𝐏𝐏𝐎𝐑𝐓:\\n👉 Telegram: [${OWNER_USERNAME}](https://t.me/${ownerClean})`, { reply_markup: menu, parse_mode: "Markdown", link_preview_options: { is_disabled: true } });
    }

    if (text === "📖 Rules / How to use") {
        const rulesMessage = `📘 𝐁𝐎𝐓 𝐔𝐒𝐀𝐆𝐄 𝐆𝐔𝐈𝐃𝐄:\\n\\n` +
            `বট ব্যবহার করে নম্বর ফিল্টার করার জন্য আগে আপনার WhatsApp অ্যাকাউন্ট কানেক্ট করতে হবে। আপনি ২টি উপায়ে কানেক্ট করতে পারেন:\\n\\n` +
            `━━━━━━ 🔑 Pairing Code ━━━━━━\\n` +
            `১. '🔑 Link via Pairing Code' বাটনটিতে চাপ দিন।\\n` +
            `২. কান্ট্রি কোড সহ আপনার নম্বরটি লিখুন (যেমন: 88017XXXXXXXX)।\\n` +
            `৩. বট আপনাকে ৮ সংখ্যার একটি পেয়ারিং কোড দেবে।\\n` +
            `৪. আপনার মোবাইলে WhatsApp > Settings > Linked Devices > Link a Device > Link with phone number instead এ গিয়ে কোডটি বসান।\\n\\n` +
            `━━━━━━ 📱 QR Code ━━━━━━\\n` +
            `১. '📱 Link via QR Code' বাটনটিতে চাপ দিন।\\n` +
            `২. বট একটি QR কোড ছবি পাঠাবে।\\n` +
            `৩. অন্য একটি ফোন দিয়ে ছবিটির স্ক্রিনশট বা ছবি তুলে আপনার মোবাইলের WhatsApp > Linked Devices > Link a Device দিয়ে স্ক্যান করুন।\\n\\n` +
            `━━━━━━ 🔍 How to Check ━━━━━━\\n` +
            `১. কানেক্ট সফল হলে '🔍 Start Checking' বাটনে চাপ দিন।\\n` +
            `২. আপনি চাইলে সরাসর বটের চ্যাটে মেসেজ আকারে নম্বর লিস্ট পাঠাতে পারেন অথবা .txt ফাইল পাঠাতে পারেন।\\n` +
            `৩. মেসেজ পাঠালে ওয়ান-ট্যাপ কপি রেজাল্ট পাবেন, আর ফাইল পাঠালে ফিল্টারড ২ টি ফাইল ও ড্যাশবোর্ড রিপোর্ট পেয়ে যাবেন।`;

        return ctx.reply(rulesMessage, { reply_markup: menu });
    }

    if (text === "🔑 Link via Pairing Code") {
        if (isConnected) return ctx.reply("✅ আপনার হোয়াটসঅ্যাপ অলরেডি কানেক্টেড!");
        
        userSessions[chatId] = { isWaConnected: false, awaitingPhoneNumber: true };
        return ctx.reply("📱 আপনার কান্ট্রি কোড সহ নম্বর লিখুন (যেমন: 88017XXXXXXXX):");
    }

    if (text === "📱 Link via QR Code") {
        if (isConnected) return ctx.reply("✅ আপনার হোয়াটসঅ্যাপ অলরেডি কানেক্টেড!");

        await ctx.reply("🔄 QR কোড জেনারেট হচ্ছে, ৩-৪ সেকেন্ড অপেক্ষা করুন...");
        connectToWhatsApp(chatId, "qr");
        return;
    }

    if (userSessions[chatId] && userSessions[chatId].awaitingPhoneNumber) {
        const cleaned = text.replace(/\\D/g, "");
        if (cleaned.length < 10) {
            return ctx.reply("❌ কান্ট্রি কোড সহ সঠিক নম্বর দিন (যেমন: 88017XXXXXXXX)।");
        }

        userSessions[chatId].awaitingPhoneNumber = false;
        await ctx.reply("⏳ পেয়ারিং কোড তৈরি হচ্ছে, ৪ সেকেন্ড অপেক্ষা করুন...");
        
        connectToWhatsApp(chatId, "pairing", cleaned);
        return;
    }

    if (text === "⚙️ Check My Connection") {
        return ctx.reply(isConnected ? "✅ আপনার হোয়াটসঅ্যাপ কানেক্টেড আছে।" : "❌ কোনো হোয়াটসঅ্যাপ কানেক্ট করা নেই।", { reply_markup: menu });
    }

    if (text === "🔍 Start Checking") {
        if (!isConnected) return ctx.reply("⚠️ আগে হোয়াটসঅ্যাপ লিঙ্ক করুন।");
        return ctx.reply("📲 কান্ট্রি কোডসহ নম্বরের লিস্ট মেসেজে অথবা .txt ফাইল আকারে পাঠান:");
    }

    if (text.startsWith("/")) return;
    if (!isConnected) return ctx.reply("⚠️ আগে আপনার হোয়াটসঅ্যাপ যুক্ত করুন।");

    const rawMatches = text.match(/(?:\\+)?\\d{10,15}/g);
    
    if (!rawMatches || rawMatches.length === 0) {
        return ctx.reply("❌ মেসেজে কোনো বৈধ ফোন নম্বর খুঁজে পাওয়া যায়নি। কান্ট্রি কোড সহ সঠিক নম্বর পাঠান।");
    }

    let numbers = [...new Set(rawMatches.map(n => n.replace(/\\D/g, "")))];

    await ctx.reply(`⏳ Processing ${numbers.length} numbers...`);
    let activeNumbers = [];
    let inactiveNumbers = [];

    const currentSock = userSessions[chatId].sock;
    const startTime = Date.now();

    for (let num of numbers) {
        try {
            const [result] = await currentSock.onWhatsApp(num);
            if (result && result.exists) {
                activeNumbers.push("🔴 `+" + result.jid.split("@")[0] + "`");
            } else {
                inactiveNumbers.push("🟢 `+" + num + "`");
            }
        } catch (err) {
            inactiveNumbers.push("🟢 `+" + num + "`");
        }
    }

    const endTime = Date.now();
    const timeTakenSeconds = ((endTime - startTime) / 1000).toFixed(2);

    const total = numbers.length;
    const freshPercent = ((inactiveNumbers.length / total) * 100).toFixed(1);
    const unfreshPercent = ((activeNumbers.length / total) * 100).toFixed(1);

    let responseText = `🔴 UNFRESH / ACTIVE :\\n` +
                        (activeNumbers.length > 0 ? activeNumbers.join("\\n") : "নেই") +
                        `\\n\\n🟢 FRESH / INACTIVE :\\n` +
                        (inactiveNumbers.length > 0 ? inactiveNumbers.join("\\n") : "নেই") +
                        `\\n\\n┌─────────────────────────────┐\\n` +
                        `│   👑 SAJIB WH CHECKER PRO 👑 \\n` +
                        `├─────────────────────────────┤\\n` +
                        `│ 📊 Status   : Completed ✅\\n` +
                        `│ ⚡ Speed    : Ultra Fast\\n` +
                        `│ ⏱️ Time     : ${timeTakenSeconds}s\\n` +
                        `├─────────────────────────────┤\\n` +
                        `│ 📦 Total    : ${total}\\n` +
                        `│ 🟢 Fresh    : ${inactiveNumbers.length} [${freshPercent}%]\\n` +
                        `│ 🔴 Unfresh  : ${activeNumbers.length} [${unfreshPercent}%]\\n` +
                        `├─────────────────────────────┤\\n` +
                        `│ 👨‍💻 Owner   : [${OWNER_USERNAME}](https://t.me/${ownerClean})\\n` +
                        `└─────────────────────────────┘`;

    await ctx.reply(responseText, { reply_markup: menu, parse_mode: "Markdown", link_preview_options: { is_disabled: true } });
});

bot.start();
console.log("🚀 Bot is running!");

restoreExistingSessions();
"""

with open("server.js", "w", encoding="utf-8") as f:
    f.write(js_code)

!pm2 start server.js --name "server"
!pm2 logs server --lines 10