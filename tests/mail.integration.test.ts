import { and, eq } from 'drizzle-orm';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type { GetReceivingEmailResponseSuccess, Resend } from 'resend';

const enabled = process.env.MAIL_INTEGRATION_TEST === '1';
test(
  'receipt replay, envelope routing, isolation and safe send retries',
  { skip: !enabled },
  async () => {
    if (!process.env.POSTGRES_URL?.includes('127.0.0.1:55461'))
      throw new Error('Integration tests require the isolated local database');
    const { db, client } = await import('../lib/db/drizzle');
    const { emails, mailboxes, receipts, outbox, threads } =
      await import('../lib/db/schema');
    const { receiveEmail } = await import('../lib/mail/receive');
    const { sendMessage } = await import('../lib/mail/send');
    try {
      const [jake] = await db
        .select()
        .from(mailboxes)
        .where(eq(mailboxes.email, 'jake@sixtyoneeighty.com'));
      const [ivar] = await db
        .select()
        .from(mailboxes)
        .where(eq(mailboxes.email, 'ivar@sixtyoneeighty.com'));
      const coverageTime = Date.parse('2026-12-15T20:00:00Z');
      const cutoff = Date.parse('2026-12-16T06:00:00Z');
      const message: GetReceivingEmailResponseSuccess = {
        object: 'email',
        id: randomUUID(),
        from: 'Test Sender <sender@example.test>',
        to: ['ivar@sixtyoneeighty.com'],
        received_for: ['jake@sixtyoneeighty.com', 'jacob@sixtyoneeighty.dev'],
        created_at: '2026-12-15T19:00:00Z',
        subject: 'Jake private fixture',
        text: 'Only Jake can read this fixture',
        html: null,
        bcc: [],
        cc: [],
        reply_to: [],
        headers: {},
        message_id: randomUUID(),
        attachments: [],
      };
      await Promise.all([
        receiveEmail(message, coverageTime),
        receiveEmail(message, coverageTime),
      ]);
      const saved = await db
        .select()
        .from(receipts)
        .where(eq(receipts.providerId, message.id));
      assert.equal(saved.length, 1);
      assert.equal(saved[0].mailboxId, jake.id);
      await assert.rejects(
        receiveEmail({ ...message, id: randomUUID(), received_for: [] }),
        /envelope/,
      );
      const ivarMessage = {
        ...message,
        id: randomUUID(),
        subject: 'Ivar private fixture',
        text: 'Only Ivar can read this fixture',
        received_for: ['ivar@sixtyoneeighty.com'],
        created_at: '2026-12-14T02:34:59.999Z',
      };
      const deliveriesFor = (id: string) =>
        db.select().from(receipts).where(eq(receipts.providerId, id));

      await receiveEmail(ivarMessage, coverageTime);
      assert.deepEqual(
        (await deliveriesFor(ivarMessage.id)).map(
          (receipt) => receipt.mailboxId,
        ),
        [ivar.id],
      );
      const coveredMessage = {
        ...ivarMessage,
        id: randomUUID(),
        created_at: '2026-12-14T02:35:00.000Z',
      };
      await Promise.all([
        receiveEmail(coveredMessage, coverageTime),
        receiveEmail(coveredMessage, coverageTime),
      ]);
      const coveredDeliveries = await deliveriesFor(coveredMessage.id);
      assert.equal(coveredDeliveries.length, 2);
      assert.deepEqual(
        new Set(coveredDeliveries.map((receipt) => receipt.mailboxId)),
        new Set([ivar.id, jake.id]),
      );
      const [jakeCopy] = await db
        .select({
          recipientAddress: emails.recipientAddress,
          body: emails.body,
        })
        .from(emails)
        .innerJoin(threads, eq(threads.id, emails.threadId))
        .where(
          and(
            eq(emails.providerId, coveredMessage.id),
            eq(threads.mailboxId, jake.id),
          ),
        );
      assert.ok(jakeCopy);
      assert.equal(jakeCopy.recipientAddress, 'ivar@sixtyoneeighty.com');
      assert.equal(jakeCopy.body, coveredMessage.text);

      const deliveredToBoth = {
        ...coveredMessage,
        id: randomUUID(),
        received_for: [
          ...coveredMessage.received_for,
          'jacob@sixtyoneeighty.dev',
        ],
      };
      await receiveEmail(deliveredToBoth, coverageTime);
      assert.equal((await deliveriesFor(deliveredToBoth.id)).length, 2);

      const lateRetry = { ...coveredMessage, id: randomUUID() };
      await receiveEmail(lateRetry, cutoff);
      assert.deepEqual(
        (await deliveriesFor(lateRetry.id)).map((receipt) => receipt.mailboxId),
        [ivar.id],
      );
      const htmlMessageId = randomUUID();
      await receiveEmail({
        ...message,
        id: htmlMessageId,
        subject: 'HTML + inline image fixture',
        text: null,
        html: '<p>See <a href="https://example.com">link</a><img src="cid:logo@example" /></p>',
        received_for: ['jake@sixtyoneeighty.com'],
        attachments: [
          {
            id: 'att_inline_1',
            filename: 'logo.png',
            size: 1234,
            content_type: 'image/png',
            content_id: '<logo@example>',
            content_disposition: 'inline',
          },
        ],
      });
      const [storedHtmlEmail] = await db
        .select()
        .from(emails)
        .where(eq(emails.providerId, htmlMessageId));
      assert.ok(storedHtmlEmail);
      assert.match(storedHtmlEmail.body || '', /See link/);
      assert.match(storedHtmlEmail.bodyHtml || '', /cid:logo@example/);
      assert.deepEqual(storedHtmlEmail.attachments, [
        {
          id: 'att_inline_1',
          filename: 'logo.png',
          size: 1234,
          contentType: 'image/png',
          contentId: '<logo@example>',
          contentDisposition: 'inline',
        },
      ]);
      let calls = 0;
      const providerIds = new Map<string, string>();
      const provider = {
        emails: {
          send: async (
            body: { from: string },
            options: { idempotencyKey: string },
          ) => {
            calls++;
            assert.equal(body.from, jake.email);
            const id = providerIds.get(options.idempotencyKey) || randomUUID();
            providerIds.set(options.idempotencyKey, id);
            return { data: { id }, error: null };
          },
        },
      } as unknown as Resend;
      const request = {
        id: randomUUID(),
        subject: 'Outbound fixture',
        body: 'Local fake provider only',
        recipientEmail: 'recipient@example.test',
      };
      const ids = await Promise.all([
        sendMessage(jake, request, provider),
        sendMessage(jake, request, provider),
      ]);
      assert.equal(ids[0], ids[1]);
      assert.equal(calls, 1);
      await assert.rejects(sendMessage(ivar, request, provider), /changed/);
      await assert.rejects(
        sendMessage(jake, { ...request, body: 'Changed payload' }, provider),
        /changed/,
      );
      const timeoutRequest = { ...request, id: randomUUID() };
      const failing = {
        emails: {
          send: async () => {
            throw new Error('simulated timeout');
          },
        },
      } as unknown as Resend;
      await assert.rejects(
        sendMessage(jake, timeoutRequest, failing),
        /timeout/,
      );
      const [pending] = await db
        .select()
        .from(outbox)
        .where(eq(outbox.id, timeoutRequest.id));
      assert.equal(pending.status, 'pending');
      await sendMessage(jake, timeoutRequest, provider);
      const [sent] = await db
        .select()
        .from(outbox)
        .where(eq(outbox.id, timeoutRequest.id));
      assert.equal(sent.status, 'accepted');
      const [thread] = await db
        .select()
        .from(threads)
        .where(eq(threads.id, sent.threadId!));
      assert.equal(thread.mailboxId, jake.id);
    } finally {
      await client.end();
    }
  },
);
