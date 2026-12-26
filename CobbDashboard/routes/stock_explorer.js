const express = require('express');
const router = express.Router();
const { sql } = require('../db');
const { GoogleGenerativeAI } = require('@google/generative-ai');

function getGeminiClient() {
    const key = (process.env.GEMINI_API_KEY || '').trim();
    if (key && key.startsWith('AIzaSy') && key.length >= 35) {
        try {
            return new GoogleGenerativeAI(key);
        } catch (e) {
            return null;
        }
    }
    return null;
}

function isSafeSelectQuery(queryStr) {
    if (!queryStr || typeof queryStr !== 'string') return false;
    const clean = queryStr.trim();
    if (!/^(\s*WITH\s+[a-zA-Z0-9_]+\s+AS\s+\([\s\S]+?\)\s*)?SELECT\b/i.test(clean)) {
        return false;
    }
    const forbidden = /\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|EXEC|EXECUTE|CREATE|MERGE|GRANT|REVOKE|SHUTDOWN)\b/i;
    return !forbidden.test(clean);
}

/**
 * POST /api/inventory/explore-query
 * Hybrid AI + SQL stock query fallback for complex or open-ended owner questions.
 */
router.post('/explore-query', async (req, res) => {
    const rawQuery = String(req.body?.query || '').trim();
    if (!rawQuery) {
        return res.status(400).json({ success: false, error: 'Query is required' });
    }

    const genAI = getGeminiClient();
    if (!genAI) {
        return res.json({
            success: false,
            fallbackUsed: 'none',
            message: 'Gemini API key is not configured on this POS PC; local smart query matching was used.'
        });
    }

    try {
        const modelName = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
        const model = genAI.getGenerativeModel({ model: modelName });

        const schemaPrompt = `You are a retail SQL Server (T-SQL) assistant for a Cobb Apparel store POS database.
Return ONLY valid JSON (no markdown fences) with this exact shape:
{
  "sql": "SELECT TOP 200 ... FROM PMT01106 p WITH (NOLOCK) INNER JOIN SKU_NAMES s WITH (NOLOCK) ON p.product_code = s.product_Code WHERE p.quantity_in_stock > 0 AND ...",
  "summaryHint": "short 1-sentence description of what this query checks"
}

Available columns in SKU_NAMES (alias s) and PMT01106 (alias p):
- s.product_Code (barcode / SKU)
- s.article_no (article number, e.g. FJTMT1097)
- s.article_name (category/item name, e.g. DENIM, SHIRTS FULL SL, CASUAL FULL SL, CASUAL TROUSER, TROUSER- FORMAL, SWEAT SHIRT EX, JACKET-EXCISE, BLAZER - EX)
- s.section_name (MENSWEAR, MENSWEAR-WN, etc.)
- s.sub_section_name (DENIM, SHIRTS FULL SL, CASUAL TROUSER, etc.)
- s.para1_name (Color, e.g. BLUE, BLACK, NAVY, D.BLUE, OLIVE)
- s.para2_name (Size, e.g. 30 (76 CM.), 32 (81 CM.), 34 (87 CM.), 36 (92 CM.), L, XL)
- s.para2_order (integer sort order for sizes)
- s.ATTR2_KEY_NAME (Fit/Cut, e.g. STRAIGHT FIT, SLIM FIT, SMART FIT, NARROW FIT, ULTRA FIT, COMFORT FIT, BOOT CUT, REGULAR FIT)
- s.ATTR4_KEY_NAME (Finish/Wash, e.g. BATA, ICE, SATIN, DOBBY, TWILL)
- s.ATTR5_KEY_NAME (Fabric, e.g. DOBBY LYCRA, 40X40 COTTON, PV, CORD, KNIT)
- s.ATTR6_KEY_NAME (Pattern, e.g. PLAIN, CHECKS, STRIPES, PRINT, DOBBY, SEMI DESIGNER)
- s.mrp (MRP price in INR)
- p.quantity_in_stock (integer stock quantity)

Rules:
1. ALWAYS select these standard columns so the UI can render articles, sizes, and barcodes:
   s.product_Code as SKU, s.article_no as ArticleNo, ISNULL(s.article_name, s.section_name) as ItemName,
   ISNULL(s.section_name, 'Uncategorized') as ProductType, ISNULL(s.sub_section_name, '') as subSectionName,
   ISNULL(s.para1_name, 'Standard') as Color, ISNULL(s.para2_name, 'Standard') as Size,
   ISNULL(s.para2_order, 99) as sizeOrder, ISNULL(s.mrp, 0) as MRP, p.quantity_in_stock as CurrentStock,
   NULLIF(NULLIF(RTRIM(ISNULL(s.ATTR2_KEY_NAME, '')), ''), 'NA') as Fit,
   NULLIF(NULLIF(RTRIM(ISNULL(s.ATTR4_KEY_NAME, '')), ''), 'NA') as Wash,
   NULLIF(NULLIF(RTRIM(ISNULL(s.ATTR5_KEY_NAME, '')), ''), 'NA') as Fabric,
   NULLIF(NULLIF(RTRIM(ISNULL(s.ATTR6_KEY_NAME, '')), ''), 'NA') as Pattern
2. Read-only SELECT ONLY. Always include WHERE p.quantity_in_stock > 0 (unless explicitly asked for out-of-stock/zero stock).
3. Use LIKE '%...%' with UPPER/case-insensitive matching for text filters. Note "jeans" = DENIM.

User question: ${JSON.stringify(rawQuery)}`;

        const aiRes = await model.generateContent(schemaPrompt);
        const text = aiRes.response.text().replace(/```json|```/gi, '').trim();
        const parsed = JSON.parse(text);

        if (!parsed.sql || !isSafeSelectQuery(parsed.sql)) {
            return res.json({
                success: false,
                error: 'Generated query did not pass read-only safety check.'
            });
        }

        const sqlRes = await sql.query(parsed.sql);
        const rows = sqlRes.recordset || [];

        return res.json({
            success: true,
            mode: 'gemini_sql',
            summaryHint: parsed.summaryHint || 'Live SQL query result',
            rows
        });
    } catch (err) {
        console.warn('[StockExplorer AI] Error:', err.message);
        return res.json({
            success: false,
            error: err.message
        });
    }
});

module.exports = router;
