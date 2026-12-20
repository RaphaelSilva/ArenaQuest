import type { MailMessage } from '@arenaquest/shared/ports';

export interface EmailChangedNoticeEmailInput {
  /** The **old** address: its owner must learn the account no longer answers to it. */
  to: string;
  name: string;
  /** The address the account signs in with from now on. */
  newEmail: string;
}

/** The notice of a confirmed e-mail change (RFC 0031 §8), mailed to the old address. It carries no link. */
export function renderEmailChangedNoticeEmail(input: EmailChangedNoticeEmailInput): MailMessage {
  const safeName = escapeHtml(input.name);
  const safeNewEmail = escapeHtml(input.newEmail);

  const subject = 'O e-mail da sua conta no ArenaQuest foi alterado';

  const html = `<!doctype html>
<html lang="pt-BR">
  <body style="margin:0;padding:24px;background:#0b0d12;color:#e8eaf0;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#141821;border-radius:16px;padding:32px;">
      <tr><td>
        <h1 style="margin:0 0 16px;font-size:22px;color:#ffffff;">Olá, ${safeName}!</h1>
        <p style="margin:0 0 16px;line-height:1.5;">
          O e-mail da sua conta no <strong>ArenaQuest</strong> foi alterado para
          <strong>${safeNewEmail}</strong>. A partir de agora é com ele que você entra na plataforma,
          e este endereço não recebe mais os avisos da conta.
        </p>
        <p style="margin:0 0 16px;line-height:1.5;">
          Por segurança, todas as sessões abertas foram encerradas.
        </p>
        <p style="margin:24px 0 0;font-size:13px;color:#a0a6b8;">
          Se não foi você quem fez essa troca, fale com a administração da plataforma o quanto antes.
        </p>
      </td></tr>
    </table>
  </body>
</html>`;

  const text = [
    `Olá, ${input.name}!`,
    '',
    `O e-mail da sua conta no ArenaQuest foi alterado para ${input.newEmail}.`,
    'A partir de agora é com ele que você entra na plataforma, e este endereço não recebe mais os avisos da conta.',
    '',
    'Por segurança, todas as sessões abertas foram encerradas.',
    'Se não foi você quem fez essa troca, fale com a administração da plataforma o quanto antes.',
  ].join('\n');

  return { to: input.to, subject, html, text };
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
