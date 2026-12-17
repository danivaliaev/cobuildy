import type { Lang } from './index'

/** Extra text for the /meta-test screen: the assessment, Pedro and the booking. */
export interface TestText {
  fbTitle: string; fbNote: string; fbNoteAuto: string; fbLoading: string; strengths: string; gaps: string; steps: string
  pedroHi: (first: string, host: string) => string; pedroBody: string; pedroRole: string
  callTitle: (min: number) => string; pickDay: string; pickTime: string; zone: (tz: string) => string
  emailLabel: string; emailPh: string; emailBad: string; book: string; booking: string
  taken: string; failed: string; noSlots: (phone: string, host: string) => string; loadingSlots: string
  doneTitle: string; doneWhen: (when: string, tz: string) => string; doneInvite: (email: string) => string; doneManual: (email: string, host: string) => string; meet: string; change: string; changing: string
  consent: string; skip: string; testMode: string
  /** late-contact funnel (Portuguese): name and phone are asked together with the booking */
  lateHi: (host: string) => string; contactLabel: string; nameLabel: string; namePh: string; nameBad: string; phoneLabel: string; phonePh: string; phoneBad: string; noSlotsLate: string; fbAfter: string
  /** the choice after the assessment: book a slot, or ask to be called */
  chooseBook: string; chooseBookSub: string; chooseCall: string; chooseCallSub: string; cbTitle: string; cbBody: (host: string) => string; cbSend: string; cbSending: string; cbDoneTitle: string; cbDone: (host: string, phone: string) => string; cbBack: string; cbConsent: string
}

export const TEST: Record<Lang, TestText> = {
  en: {
    fbTitle: 'Your project, as an investor would see it', fbNote: 'A first assessment written by AI from your answers. It is not investment advice and does not promise funding.', fbNoteAuto: 'A first assessment calculated from your answers. It is not investment advice and does not promise funding.', fbLoading: 'Writing your assessment…',
    strengths: 'What works', gaps: 'What to strengthen', steps: 'Next steps',
    pedroHi: (first, h) => `Hi ${first}, I'm ${h}.`, pedroBody: "I'd be glad to talk through how we can help with your project. Pick a time that suits you and we'll go through it together.", pedroRole: 'Cobuildy',
    callTitle: min => `Book a ${min}-minute video call`, pickDay: 'Day', pickTime: 'Time', zone: tz => `Times shown in your time zone (${tz})`,
    emailLabel: 'Your email, for the invitation', emailPh: 'name@company.com', emailBad: 'Enter a valid email address.', book: 'Book the call', booking: 'Booking…',
    taken: 'That time was just taken. Pick another one.', failed: 'We could not book that time. Try again in a moment.', noSlots: (phone, h) => `There are no free times this week. ${h} will contact you on ${phone}.`, loadingSlots: 'Loading free times…',
    doneTitle: "You're booked", doneWhen: (w, tz) => `${w} (${tz})`, doneInvite: email => `A calendar invitation is on its way to ${email}.`, doneManual: (email, h) => `${h} will confirm by email to ${email}.`, meet: 'Video call link', change: 'Change time', changing: 'Changing…',
    consent: 'By booking you agree that Cobuildy may contact you about your project.', skip: 'Prefer to skip the call? Create your account', testMode: 'Test mode: the calendar is not connected yet, so the booking is saved but no invitation is sent.',
    lateHi: h => `Hi, I'm ${h}.`, contactLabel: 'Your details, for the invitation', nameLabel: 'Your name', namePh: 'Your name', nameBad: 'Enter your name.', phoneLabel: 'Your phone', phonePh: 'Phone, e.g. +34 600 123 456', phoneBad: 'Enter a phone number with the country code.', noSlotsLate: 'No free times this week. Write to info@cobuildy.com and we will find a time.', fbAfter: 'Your call is booked. Here is our first assessment of your project.',
    chooseBook: 'Book a meeting', chooseBookSub: 'Pick a day and time', chooseCall: 'Call me', chooseCallSub: 'We call you', cbTitle: 'Leave your details and we will call you', cbBody: h => `${h} will call you as soon as possible, during working hours.`, cbSend: 'Call me back', cbSending: 'Sending…', cbDoneTitle: 'Got it', cbDone: (h, p) => `${h} will call you on ${p} as soon as possible, during working hours.`, cbBack: '← Back', cbConsent: 'By sending you agree that Cobuildy may contact you about your project.',
  },
  es: {
    fbTitle: 'Tu proyecto, como lo vería un inversor', fbNote: 'Una primera valoración escrita por IA a partir de tus respuestas. No es asesoramiento de inversión ni promete financiación.', fbNoteAuto: 'Una primera valoración calculada a partir de tus respuestas. No es asesoramiento de inversión ni promete financiación.', fbLoading: 'Escribiendo tu valoración…',
    strengths: 'Lo que funciona', gaps: 'Qué reforzar', steps: 'Próximos pasos',
    pedroHi: (first, h) => `Hola ${first}, soy ${h}.`, pedroBody: 'Estaré encantado de hablar contigo sobre cómo podemos ayudarte con tu proyecto. Elige la hora que mejor te venga y lo vemos juntos.', pedroRole: 'Cobuildy',
    callTitle: min => `Reserva una videollamada de ${min} minutos`, pickDay: 'Día', pickTime: 'Hora', zone: tz => `Horas en tu zona horaria (${tz})`,
    emailLabel: 'Tu email, para la invitación', emailPh: 'nombre@empresa.com', emailBad: 'Introduce un email válido.', book: 'Reservar la llamada', booking: 'Reservando…',
    taken: 'Esa hora se acaba de ocupar. Elige otra.', failed: 'No hemos podido reservar esa hora. Inténtalo de nuevo en un momento.', noSlots: (phone, h) => `No hay horas libres esta semana. ${h} te contactará en el ${phone}.`, loadingSlots: 'Cargando horas libres…',
    doneTitle: 'Reserva confirmada', doneWhen: (w, tz) => `${w} (${tz})`, doneInvite: email => `Te hemos enviado una invitación de calendario a ${email}.`, doneManual: (email, h) => `${h} te lo confirmará por email a ${email}.`, meet: 'Enlace de la videollamada', change: 'Cambiar la hora', changing: 'Cambiando…',
    consent: 'Al reservar aceptas que Cobuildy pueda contactarte sobre tu proyecto.', skip: '¿Prefieres saltarte la llamada? Crea tu cuenta', testMode: 'Modo de prueba: el calendario aún no está conectado, así que la reserva se guarda pero no se envía invitación.',
    lateHi: h => `Hola, soy ${h}.`, contactLabel: 'Tus datos, para la invitación', nameLabel: 'Tu nombre', namePh: 'Tu nombre', nameBad: 'Introduce tu nombre.', phoneLabel: 'Tu teléfono', phonePh: 'Teléfono, p. ej. +34 600 123 456', phoneBad: 'Introduce un teléfono con el prefijo del país.', noSlotsLate: 'No hay horas libres esta semana. Escribe a info@cobuildy.com y buscamos una hora.', fbAfter: 'Tu llamada está reservada. Aquí tienes nuestra primera valoración de tu proyecto.',
    chooseBook: 'Reservar una reunión', chooseBookSub: 'Elige día y hora', chooseCall: 'Llámame', chooseCallSub: 'Te llamamos nosotros', cbTitle: 'Déjanos tus datos y te llamamos', cbBody: h => `${h} te llamará lo antes posible, en horario laboral.`, cbSend: 'Que me llamen', cbSending: 'Enviando…', cbDoneTitle: 'Recibido', cbDone: (h, p) => `${h} te llamará al ${p} lo antes posible, en horario laboral.`, cbBack: '← Volver', cbConsent: 'Al enviar aceptas que Cobuildy pueda contactarte sobre tu proyecto.',
  },
  pt: {
    fbTitle: 'O seu projeto, como um investidor o veria', fbNote: 'Uma primeira avaliação escrita por IA a partir das suas respostas. Não é aconselhamento de investimento nem promete financiamento.', fbNoteAuto: 'Uma primeira avaliação calculada a partir das suas respostas. Não é aconselhamento de investimento nem promete financiamento.', fbLoading: 'A escrever a sua avaliação…',
    strengths: 'O que funciona', gaps: 'O que reforçar', steps: 'Próximos passos',
    pedroHi: (first, h) => `Olá ${first}, sou o ${h}.`, pedroBody: 'Terei todo o gosto em conversar consigo sobre como podemos ajudar com o seu projeto. Escolha a hora que lhe convier e vemos juntos.', pedroRole: 'Cobuildy',
    callTitle: min => `Marque uma videochamada de ${min} minutos`, pickDay: 'Dia', pickTime: 'Hora', zone: tz => `Horas no seu fuso horário (${tz})`,
    emailLabel: 'O seu email, para o convite', emailPh: 'nome@empresa.com', emailBad: 'Introduza um email válido.', book: 'Marcar a chamada', booking: 'A marcar…',
    taken: 'Essa hora acabou de ser ocupada. Escolha outra.', failed: 'Não foi possível marcar essa hora. Tente novamente dentro de instantes.', noSlots: (phone, h) => `Não há horas livres esta semana. O ${h} contactará o ${phone}.`, loadingSlots: 'A carregar horas livres…',
    doneTitle: 'Marcação confirmada', doneWhen: (w, tz) => `${w} (${tz})`, doneInvite: email => `Enviámos um convite de calendário para ${email}.`, doneManual: (email, h) => `O ${h} confirmará por email para ${email}.`, meet: 'Ligação da videochamada', change: 'Alterar a hora', changing: 'A alterar…',
    consent: 'Ao marcar, aceita que a Cobuildy o possa contactar sobre o seu projeto.', skip: 'Prefere dispensar a chamada? Crie a sua conta', testMode: 'Modo de teste: o calendário ainda não está ligado, pelo que a marcação fica guardada mas não é enviado convite.',
    lateHi: h => `Olá, sou o ${h}.`, contactLabel: 'Os seus dados, para o convite', nameLabel: 'O seu nome', namePh: 'O seu nome', nameBad: 'Introduza o seu nome.', phoneLabel: 'O seu telefone', phonePh: 'Telefone, p. ex. +351 912 345 678', phoneBad: 'Introduza um telefone com o indicativo do país.', noSlotsLate: 'Não há horas livres esta semana. Escreva para info@cobuildy.com e encontramos uma hora.', fbAfter: 'A sua chamada está marcada. Aqui está a nossa primeira avaliação do seu projeto.',
    chooseBook: 'Marcar uma reunião', chooseBookSub: 'Escolha o dia e a hora', chooseCall: 'Ligue-me', chooseCallSub: 'Nós ligamos-lhe', cbTitle: 'Deixe-nos os seus dados e ligamos-lhe', cbBody: h => `O ${h} ligar-lhe-á o mais depressa possível, em horário de expediente.`, cbSend: 'Quero que me liguem', cbSending: 'A enviar…', cbDoneTitle: 'Recebido', cbDone: (h, p) => `O ${h} ligará para ${p} o mais depressa possível, em horário de expediente.`, cbBack: '← Voltar', cbConsent: 'Ao enviar, aceita que a Cobuildy o possa contactar sobre o seu projeto.',
  },
}
