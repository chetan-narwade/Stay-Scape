const express = require("express");
const router = express.Router();
const chatController = require("../controllers/chat");

router.get("/chatbot", chatController.renderChatbot);

router.post("/", chatController.getChatbotReply);
router.post("/clear", chatController.clearChat);


module.exports = router;
