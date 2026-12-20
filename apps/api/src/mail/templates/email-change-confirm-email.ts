import type { MailMessage } from '@arenaquest/shared/ports';

export interface EmailChangeConfirmEmailInput {
  /** The **new** address: the link proves its owner asked for the change. */
  to: string;
  name: string;
  confirmUrl: string;
}

/** The confirmation link of an e-mail change (RFC 0031 §8), mailed to the new address. */
export function renderEmailChangeConfirmEmail(input: EmailChangeConfirmEmailInput): MailMessage {
  const safeName = escapeHtml(input.name);
  const safeUrl = escapeHtml(input.confirmUrl);

  const subject = 'Confirme seu novo e-mail no ArenaQuest';

  const html = `<!doctype html>
<html lang="pt-BR">
  <body style="margin:0;padding:24px;background:#0b0d12;color:#e8eaf0;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#141821;border-radius:16px;padding:32px;">
      <tr><td>
        <h1 style="margin:0 0 16px;font-size:22px;color:#ffffff;">Olá, ${safeName}!</h1>
        <p style="margin:0 0 16px;line-height:1.5;">
          Recebemos um pedido para usar este endereço como o e-mail da sua conta no <strong>ArenaQuest</strong>.
          Clique no botão abaixo para confirmar a troca:
        </p>
        <p style="margin:24px 0;text-align:center;">
          <a href="${safeUrl}"
             style="display:inline-block;padding:14px 28px;background:#7c5cff;color:#ffffff;text-decoration:none;font-weight:600;border-radius:10px;">
            Confirmar novo e-mail
          </a>
        </p>
        <p style="margin:0 0 8px;line-height:1.5;font-size:13px;color:#a0a6b8;">
          Se o botão não funcionar, copie e cole este endereço no seu navegador:
        </p>
        <p style="margin:0 0 16px;word-break:break-all;font-size:13px;color:#a0a6b8;">
          ${safeUrl}
        </p>
        <p style="margin:24px 0 0;font-size:13px;color:#a0a6b8;">
          Este link expira em <strong>1 hora</strong>. Até a confirmação, você continua entrando com o e-mail atual.
          Se você não pediu essa troca, ignore este e-mail — nada será alterado.
        </p>
      </td></tr>
    </table>
  </body>
</html>`;

  const text = [
    `Olá, ${input.name}!`,
    '',
    'Recebemos um pedido para usar este endereço como o e-mail da sua conta no ArenaQuest.',
    'Acesse o link abaixo para confirmar a troca:',
    input.confirmUrl,
    '',
    'Este link expira em 1 hora. Até a confirmação, você continua entrando com o e-mail atual.',
    'Se você não pediu essa troca, ignore este e-mail — nada será alterado.',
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
