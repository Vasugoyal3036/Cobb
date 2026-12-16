const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const http = require('http');

const { createWhatsAppInboxRouter, normalizePhone10 } = require('./whatsapp_inbox');

function makeTempFile(name) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cobb-wa-inbox-'));
    return { dir, file: path.join(dir, name) };
}

function startApp(router) {
    const app = express();
    app.use(express.json());
    app.use('/api/whatsapp/inbox', router);
    return new Promise((resolve) => {
        const server = app.listen(0, '127.0.0.1', () => {
            const addr = server.address();
            resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
        });
    });
}

describe('WhatsApp Inbox Router', () => {
    let tmp;
    let server;
    let baseUrl;
    let gatewayCalls;

    beforeEach(async () => {
        tmp = makeTempFile('whatsapp_inbox.json');
        gatewayCalls = [];
        const router = createWhatsAppInboxRouter({
            inboxFile: tmp.file,
            resolveStoreIdentity: () => ({ storeId: 'STORE_NIGDHU_002' }),
            fetchImpl: async (url, opts) => {
                gatewayCalls.push({ url, body: JSON.parse(opts.body) });
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({ success: true, type: 'text' })
                };
            }
        });
        const started = await startApp(router);
        server = started.server;
        baseUrl = started.baseUrl;
    });

    afterEach(async () => {
        await new Promise((resolve) => server.close(resolve));
        fs.rmSync(tmp.dir, { recursive: true, force: true });
    });

    it('normalizes 10-digit Indian phone numbers cleanly', () => {
        assert.equal(normalizePhone10('+91 83605-11290'), '8360511290');
        assert.equal(normalizePhone10('918360511290'), '8360511290');
        assert.equal(normalizePhone10('12345'), '');
    });

    it('logs inbound messages, deduplicates by waMessageId, and marks thread read', async () => {
        const log1 = await fetch(`${baseUrl}/api/whatsapp/inbox/log`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                phone: '918360511290',
                customerName: 'Aarav',
                direction: 'in',
                body: 'Ispe badi jaldi reply de diya',
                waMessageId: 'wa_msg_1'
            })
        }).then(r => r.json());

        assert.equal(log1.success, true);
        assert.equal(log1.thread.unreadCount, 1);

        // Duplicate waMessageId should not increment unreadCount
        const dup = await fetch(`${baseUrl}/api/whatsapp/inbox/log`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                phone: '918360511290',
                direction: 'in',
                body: 'Ispe badi jaldi reply de diya',
                waMessageId: 'wa_msg_1'
            })
        }).then(r => r.json());
        assert.equal(dup.deduplicated, true);

        const threadsRes = await fetch(`${baseUrl}/api/whatsapp/inbox/threads`).then(r => r.json());
        assert.equal(threadsRes.totalUnread, 1);
        assert.equal(threadsRes.threads.length, 1);
        assert.equal(threadsRes.threads[0].customerName, 'Aarav');

        await fetch(`${baseUrl}/api/whatsapp/inbox/mark-read`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ phone: '8360511290' })
        });

        const afterRead = await fetch(`${baseUrl}/api/whatsapp/inbox/threads`).then(r => r.json());
        assert.equal(afterRead.totalUnread, 0);
    });

    it('blocks cashier role from replying and allows owner/manager reply without checkout poll', async () => {
        const denied = await fetch(`${baseUrl}/api/whatsapp/inbox/reply`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                phone: '8360511290',
                message: 'Hello!',
                senderRole: 'cashier'
            })
        });
        assert.equal(denied.status, 403);

        const okRes = await fetch(`${baseUrl}/api/whatsapp/inbox/reply`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                phone: '8360511290',
                message: 'Sorry for the confusion, how can we help?',
                senderRole: 'owner',
                senderName: 'Parbhat'
            })
        }).then(r => r.json());

        assert.equal(okRes.success, true);
        assert.equal(gatewayCalls.length, 1);
        assert.equal(gatewayCalls[0].body.isManualReply, true);
        assert.equal(gatewayCalls[0].body.skipCheckoutPoll, true);
        assert.equal(gatewayCalls[0].body.number, '918360511290');
    });
});
