const Groq = require("groq-sdk");
const Listing = require("../models/listing");
const wrapAsync = require("../utils/wrapAsync");




let groq;
function getGroq() {
    if (!process.env.GROQ_API_KEY) {
        return null;
    }
    if (!groq) groq = new Groq({ apiKey: process.env.GROQ_API_KEY });
    return groq;
}

module.exports.renderChatbot = wrapAsync(async(req, res) => {
    res.render("listings/chat");
});


module.exports.getChatbotReply = wrapAsync(async (req, res) => {
    const { message } = req.body;
    if (typeof message !== "string" || !message.trim()) {
        return res.status(400).json({ reply: "Message is required." });
    }
    if (message.length > 2000) {
        return res.status(400).json({ reply: "Please keep messages under 2,000 characters." });
    }
    const client = getGroq();
    if (!client) {
        return res.status(503).json({ reply: "The chatbot is temporarily unavailable." });
    }

    const listings = await Listing.find()
            .select("title price location category")
            .limit(8)
            .lean();

        const systemPrompt = `
You are Stay Scape's official chatbot.

You must ONLY answer using the data provided below.
Never guess.
Never create fake prices or fake locations.

You help only with:
- listings
- prices
- locations
- booking steps
- cancellation rules

If the answer is not in the data, reply exactly:
"Sorry, I do not have that information right now."

Reply in short bullet points.
`;

    const completion = await client.chat.completions.create({
            model: "llama-3.1-8b-instant",
            temperature: 0.2,
            messages: [
                {
                    role: "system",
                    content:
                        systemPrompt +
                        "\n\nDATA:\n" +
                        JSON.stringify(listings)
                },
                {
                    role: "user",
                    content: message.trim()
                }
            ]
        });

    const reply = completion.choices[0]?.message?.content ||
        "Sorry, I could not generate a reply.";

    return res.json({ reply });
});

module.exports.clearChat = (req, res) => res.sendStatus(204);