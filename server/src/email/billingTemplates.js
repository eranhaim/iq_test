/**
 * Billing emails in Spanish, Russian and Italian (English and Hebrew are in
 * mailer.js). Same facts as the English text: amounts, dates, how to cancel.
 * Drafts pending native-speaker and legal review, like all billing texts.
 */
export const EXTRA_TEMPLATES = {
  subscription_expired: {
    en: (d) => ({
      subject: "Your IQSona premium access has ended",
      body:
        `Your premium access ended on ${d.endedOn}. You won't be charged.
` +
        `Your purchased report stays yours, and you can rejoin any time: ${d.accountUrl}`,
    }),
    he: (d) => ({
      subject: "הגישה שלך לפרימיום של IQSona הסתיימה",
      body:
        `הגישה שלך לפרימיום הסתיימה ב-${d.endedOn}. לא תחויב.
` +
        `הדוח שרכשת נשאר שלך, ואפשר להצטרף שוב בכל עת: ${d.accountUrl}`,
    }),
    es: (d) => ({
      subject: "Tu acceso premium a IQSona ha terminado",
      body:
        `Tu acceso premium terminó el ${d.endedOn}. No se te cobrará.
` +
        `Tu informe comprado sigue siendo tuyo y puedes volver cuando quieras: ${d.accountUrl}`,
    }),
    ru: (d) => ({
      subject: "Ваш премиум-доступ IQSona закончился",
      body:
        `Ваш премиум-доступ закончился ${d.endedOn}. Списаний не будет.
` +
        `Купленный отчёт остаётся у вас, а вернуться можно в любой момент: ${d.accountUrl}`,
    }),
    it: (d) => ({
      subject: "Il tuo accesso premium a IQSona è terminato",
      body:
        `Il tuo accesso premium è terminato il ${d.endedOn}. Non ti verrà addebitato nulla.
` +
        `Il report acquistato resta tuo e puoi tornare quando vuoi: ${d.accountUrl}`,
    }),
  },
  payment_confirmation: {
    es: (d) => ({
      subject: "Tu pago a IQSona está confirmado",
      body:
        `Gracias. Hemos recibido ${d.amount}.\n\n` +
        `Tu informe de la evaluación está desbloqueado y sigue siendo tuyo.\n` +
        `El acceso premium está activo hasta el ${d.renewsOn}.\n\n` +
        `Si no cancelas antes del ${d.renewsOn}, te cobraremos ${d.renewal} el ${d.renewsOn} ` +
        `y después ${d.renewal} cada mes hasta que canceles.\n\n` +
        `Puedes cancelar en cualquier momento en tu cuenta: ${d.accountUrl}`,
    }),
    ru: (d) => ({
      subject: "Ваш платёж IQSona подтверждён",
      body:
        `Спасибо. Мы получили ${d.amount}.\n\n` +
        `Ваш отчёт об оценке открыт и остаётся у вас.\n` +
        `Премиум-доступ действует до ${d.renewsOn}.\n\n` +
        `Если вы не отмените подписку до ${d.renewsOn}, ${d.renewsOn} мы спишем ${d.renewal}, ` +
        `а затем будем списывать ${d.renewal} каждый месяц, пока вы её не отмените.\n\n` +
        `Отменить можно в любой момент в аккаунте: ${d.accountUrl}`,
    }),
    it: (d) => ({
      subject: "Il tuo pagamento a IQSona è confermato",
      body:
        `Grazie. Abbiamo ricevuto ${d.amount}.\n\n` +
        `Il report della valutazione è sbloccato e resta tuo.\n` +
        `L'accesso premium è attivo fino al ${d.renewsOn}.\n\n` +
        `Se non annulli prima del ${d.renewsOn}, il ${d.renewsOn} addebiteremo ${d.renewal} ` +
        `e poi ${d.renewal} ogni mese finché non annulli.\n\n` +
        `Puoi annullare in qualsiasi momento dal tuo account: ${d.accountUrl}`,
    }),
  },
  renewal_reminder: {
    es: (d) => ({
      subject: `Recordatorio: el ${d.renewsOn} se cobrarán ${d.renewal}`,
      body:
        `Tus 7 días de acceso premium terminan el ${d.renewsOn}.\n\n` +
        `El ${d.renewsOn} te cobraremos ${d.renewal} y después ${d.renewal} cada mes hasta que canceles.\n\n` +
        `Si no quieres continuar, cancela antes del ${d.renewsOn} en tu cuenta: ${d.accountUrl}\n` +
        `Tu informe comprado sigue siendo tuyo en cualquier caso.`,
    }),
    ru: (d) => ({
      subject: `Напоминание: ${d.renewsOn} будет списано ${d.renewal}`,
      body:
        `Ваши 7 дней премиум-доступа заканчиваются ${d.renewsOn}.\n\n` +
        `${d.renewsOn} мы спишем ${d.renewal}, а затем ${d.renewal} каждый месяц, пока вы не отмените подписку.\n\n` +
        `Если не хотите продолжать, отмените подписку до ${d.renewsOn} в аккаунте: ${d.accountUrl}\n` +
        `Купленный отчёт в любом случае остаётся у вас.`,
    }),
    it: (d) => ({
      subject: `Promemoria: il ${d.renewsOn} verranno addebitati ${d.renewal}`,
      body:
        `I tuoi 7 giorni di accesso premium terminano il ${d.renewsOn}.\n\n` +
        `Il ${d.renewsOn} addebiteremo ${d.renewal} e poi ${d.renewal} ogni mese finché non annulli.\n\n` +
        `Se non vuoi continuare, annulla prima del ${d.renewsOn} dal tuo account: ${d.accountUrl}\n` +
        `Il report acquistato resta comunque tuo.`,
    }),
  },
  renewal_receipt: {
    es: (d) => ({
      subject: "Tu suscripción a IQSona se ha renovado",
      body:
        `Hemos cobrado ${d.amount}. El acceso premium está activo hasta el ${d.periodEnd}.\n` +
        `Próximo cobro: ${d.amount} el ${d.periodEnd}, salvo que canceles.\n\n` +
        `Gestionar o cancelar: ${d.accountUrl}`,
    }),
    ru: (d) => ({
      subject: "Ваша подписка IQSona продлена",
      body:
        `Мы списали ${d.amount}. Премиум-доступ действует до ${d.periodEnd}.\n` +
        `Следующее списание: ${d.amount} ${d.periodEnd}, если вы не отмените подписку.\n\n` +
        `Управление и отмена: ${d.accountUrl}`,
    }),
    it: (d) => ({
      subject: "Il tuo abbonamento IQSona è stato rinnovato",
      body:
        `Abbiamo addebitato ${d.amount}. L'accesso premium è attivo fino al ${d.periodEnd}.\n` +
        `Prossimo addebito: ${d.amount} il ${d.periodEnd}, salvo annullamento.\n\n` +
        `Gestisci o annulla: ${d.accountUrl}`,
    }),
  },
  payment_failed: {
    es: (d) => ({
      subject: "No pudimos renovar tu suscripción a IQSona",
      body: d.retryOn
        ? `Tu pago de ${d.amount} fue rechazado. El acceso premium está en pausa.\n` +
          `Lo intentaremos de nuevo el ${d.retryOn}. También puedes cancelar: ${d.accountUrl}\n` +
          `Tu informe comprado sigue disponible.`
        : `Tu pago de ${d.amount} fue rechazado de nuevo, así que tu suscripción ha terminado. ` +
          `No se te volverá a cobrar.\nTu informe comprado sigue disponible: ${d.accountUrl}`,
    }),
    ru: (d) => ({
      subject: "Не удалось продлить вашу подписку IQSona",
      body: d.retryOn
        ? `Платёж на сумму ${d.amount} отклонён. Премиум-доступ приостановлен.\n` +
          `Мы попробуем снова ${d.retryOn}. Вы также можете отменить подписку: ${d.accountUrl}\n` +
          `Купленный отчёт остаётся доступным.`
        : `Платёж на сумму ${d.amount} снова отклонён, поэтому подписка завершена. ` +
          `Больше списаний не будет.\nКупленный отчёт остаётся доступным: ${d.accountUrl}`,
    }),
    it: (d) => ({
      subject: "Non è stato possibile rinnovare il tuo abbonamento IQSona",
      body: d.retryOn
        ? `Il pagamento di ${d.amount} è stato rifiutato. L'accesso premium è in pausa.\n` +
          `Riproveremo il ${d.retryOn}. Puoi anche annullare: ${d.accountUrl}\n` +
          `Il report acquistato resta disponibile.`
        : `Il pagamento di ${d.amount} è stato rifiutato di nuovo, quindi l'abbonamento è terminato. ` +
          `Non ti verrà addebitato altro.\nIl report acquistato resta disponibile: ${d.accountUrl}`,
    }),
  },
  cancellation_confirmation: {
    es: (d) => ({
      subject: "Tu suscripción a IQSona está cancelada",
      body:
        `Tu suscripción está cancelada. No se te volverá a cobrar.\n` +
        (d.accessUntil ? `El acceso premium continúa hasta el ${d.accessUntil}.\n` : "") +
        `Tu informe comprado sigue siendo tuyo: ${d.accountUrl}`,
    }),
    ru: (d) => ({
      subject: "Ваша подписка IQSona отменена",
      body:
        `Ваша подписка отменена. Больше списаний не будет.\n` +
        (d.accessUntil ? `Премиум-доступ действует до ${d.accessUntil}.\n` : "") +
        `Купленный отчёт остаётся у вас: ${d.accountUrl}`,
    }),
    it: (d) => ({
      subject: "Il tuo abbonamento IQSona è annullato",
      body:
        `Il tuo abbonamento è annullato. Non ti verrà addebitato altro.\n` +
        (d.accessUntil ? `L'accesso premium continua fino al ${d.accessUntil}.\n` : "") +
        `Il report acquistato resta tuo: ${d.accountUrl}`,
    }),
  },
  refund_issued: {
    es: (d) => ({
      subject: `Te hemos reembolsado ${d.amount}`,
      body:
        `Un cobro de renovación de ${d.amount} se procesó justo cuando cancelaste tu suscripción. ` +
        `Lo hemos reembolsado por completo; puede tardar unos días en aparecer en tu extracto.\n\n` +
        `Tu cuenta: ${d.accountUrl}`,
    }),
    ru: (d) => ({
      subject: `Мы вернули ${d.amount}`,
      body:
        `Списание за продление на сумму ${d.amount} прошло как раз в момент отмены подписки. ` +
        `Мы полностью вернули эту сумму; она может появиться в выписке через несколько дней.\n\n` +
        `Ваш аккаунт: ${d.accountUrl}`,
    }),
    it: (d) => ({
      subject: `Ti abbiamo rimborsato ${d.amount}`,
      body:
        `Un addebito di rinnovo di ${d.amount} è andato a buon fine proprio mentre annullavi l'abbonamento. ` +
        `L'abbiamo rimborsato per intero; potrebbero volerci alcuni giorni prima che compaia nell'estratto conto.\n\n` +
        `Il tuo account: ${d.accountUrl}`,
    }),
  },
};

/** Login code email copy for every language. */
export const LOGIN_COPY = {
  en: {
    subject: (code) => `${code} is your IQSona login code`,
    body: "Your login code is:",
    note: "It expires in 10 minutes. If you didn't request it, you can ignore this email.",
  },
  he: {
    subject: (code) => `${code} הוא קוד הכניסה שלך ל-IQSona`,
    body: "קוד הכניסה שלך:",
    note: "הקוד בתוקף ל-10 דקות. אם לא ביקשת אותו, אפשר להתעלם מהמייל הזה.",
  },
  es: {
    subject: (code) => `${code} es tu código de acceso a IQSona`,
    body: "Tu código de acceso es:",
    note: "Caduca en 10 minutos. Si no lo has pedido, puedes ignorar este correo.",
  },
  ru: {
    subject: (code) => `${code} — ваш код входа в IQSona`,
    body: "Ваш код входа:",
    note: "Код действует 10 минут. Если вы его не запрашивали, просто проигнорируйте это письмо.",
  },
  it: {
    subject: (code) => `${code} è il tuo codice di accesso a IQSona`,
    body: "Il tuo codice di accesso è:",
    note: "Scade tra 10 minuti. Se non l'hai richiesto, puoi ignorare questa email.",
  },
};
