/* Stalwart client feedback page. Plain ES5 so it runs on older phones.
   Nothing is saved until the client presses a Send button: email security
   scanners open links, so opening a link must never count as an answer. */
(function () {
  'use strict';

  var T = {
    en: {
      tagline: 'Client feedback',
      loading: 'Loading…',
      qOne: 'How would you rate our security service at {unit}?',
      qMany: 'How would you rate our security service at your {n} sites?',
      lead: 'It takes less than a minute.',
      rateEach: 'Rate each site. You can skip any site.',
      answeredBefore: 'You answered before. You can change your answer and send it again.',
      r4: 'Excellent', r3: 'Good', r2: 'Average', r1: 'Poor',
      whatAttention: 'What needs attention?',
      tickAll: 'Tap all that apply.',
      tellMore: 'Tell us more (optional)',
      addComment: 'Add a comment (optional)',
      comment: 'Comment (optional)',
      a_guards: 'Guards and supervisors', a_vacancies: 'Vacancies and overtime', a_incidents: 'Incident handling',
      a_operations: 'Operations team', a_training: 'Training', a_night: 'Night checks',
      a_documentation: 'Documentation and reports', a_other: 'Something else',
      callMe: 'Please call me about this',
      callOnFile: 'We will call you on the number ending {d}.',
      otherNumber: 'Use another number',
      phone: 'Phone number',
      send: 'Send feedback',
      sending: 'Sending…',
      savingNow: 'Sending your feedback…',
      notSent: 'Your feedback was not sent.',
      pickRating: 'Please choose a rating first.',
      badPhone: 'Please enter a phone number we can call, for example 98450 12345.',
      thanks: 'Thank you for your feedback',
      received: 'Your feedback has been submitted successfully.',
      sorry: 'We are sorry it is not right. Our team will call you within {h} hours to discuss the next steps.',
      change: 'Edit my feedback',
      urgentQ: 'Urgent security issue?',
      callP: 'Call {p}',
      or: 'or',
      reportHere: 'report it here',
      privacy: 'Your answers are used only to improve our service and are kept for {d} days.',
      urgentTitle: 'Report an urgent security issue',
      fastest: 'The fastest way is to call:',
      callNow: 'Call {p} now',
      orTell: 'Or tell us here, and we will alert our team at once.',
      whichSite: 'Which site?',
      happening: 'What is happening?',
      callBack: 'Number to call you back',
      callBackHint: 'Leave blank to use the number ending {d}.',
      sendNow: 'Send now',
      describe: 'Please describe the issue.',
      urgentSentTitle: 'Your report has been sent',
      urgentSent: 'Our team has been alerted and will call you back.',
      stillCall: 'If it cannot wait, call {p}.',
      back: 'Back to feedback',
      closedTitle: 'This feedback round has closed',
      closed: 'Thank you. If something needs attention, please tell us.',
      callOffice: 'Call us on {p}.',
      badLinkTitle: 'This link is not valid',
      badLink: 'Please use the link in our latest email.',
      busy: 'Too many tries. Please wait a few minutes and try again.',
      server: 'Something went wrong on our side. Please try again in a minute.',
      offline: 'No internet connection. Please try again.',
      tryAgain: 'Try again',
      noLinkTitle: 'Please use your feedback link',
      noLink: 'Open the link in our email to give feedback.',
      noLinkWhy: 'Each client gets a personal link by email, so only they can answer for their sites.',
      test: 'Test link: answers are saved as test data.',
      fixedQ: 'Is the issue at {unit} fixed now?',
      reported: 'You told us about it on {date}.',
      yes: 'Yes, it is fixed',
      no: 'No, not yet',
      stillWrong: 'What is still not right? (optional)',
      sendAnswer: 'Send answer',
      pickAnswer: 'Please choose Yes or No.',
      confirmYes: 'Thank you for confirming. We have closed this issue.',
      confirmNo: 'Thank you for telling us. We have reopened it and our team will call you.',
      already: 'We already have your answer. Thank you.',
      issueClosed: 'This issue is closed. Thank you.',
      stillWorking: 'Our team is still working on this issue. We will ask you once it is fixed.',
      stopTitle: 'Unsubscribe from feedback emails',
      stopLine: 'You will no longer receive our feedback emails.',
      stopService: 'This does not affect your security service in any way.',
      stopBtn: 'Unsubscribe',
      feedbackInstead: 'Give feedback instead',
      stopDoneTitle: 'You have been unsubscribed',
      stopDone: 'You will not receive any more feedback emails from us. This does not affect your security service.',
      stopAlready: 'You are already unsubscribed'
    },
    kn: {
      tagline: 'ಗ್ರಾಹಕರ ಪ್ರತಿಕ್ರಿಯೆ',
      loading: 'ಲೋಡ್ ಆಗುತ್ತಿದೆ…',
      qOne: '{unit} ನಲ್ಲಿ ನಮ್ಮ ಭದ್ರತಾ ಸೇವೆ ಹೇಗಿದೆ?',
      qMany: 'ನಿಮ್ಮ {n} ಸ್ಥಳಗಳಲ್ಲಿ ನಮ್ಮ ಭದ್ರತಾ ಸೇವೆ ಹೇಗಿದೆ?',
      lead: 'ಇದಕ್ಕೆ ಒಂದು ನಿಮಿಷಕ್ಕಿಂತ ಕಡಿಮೆ ಸಮಯ ಸಾಕು.',
      rateEach: 'ಪ್ರತಿ ಸ್ಥಳಕ್ಕೆ ರೇಟಿಂಗ್ ನೀಡಿ. ಯಾವುದೇ ಸ್ಥಳವನ್ನು ಬಿಡಬಹುದು.',
      answeredBefore: 'ನೀವು ಹಿಂದೆ ಉತ್ತರಿಸಿದ್ದೀರಿ. ಉತ್ತರವನ್ನು ಬದಲಿಸಿ ಮತ್ತೆ ಕಳುಹಿಸಬಹುದು.',
      r4: 'ಅತ್ಯುತ್ತಮ', r3: 'ಉತ್ತಮ', r2: 'ಸಾಧಾರಣ', r1: 'ಕಳಪೆ',
      whatAttention: 'ಯಾವುದನ್ನು ಸರಿಪಡಿಸಬೇಕು?',
      tickAll: 'ಅನ್ವಯವಾಗುವ ಎಲ್ಲವನ್ನೂ ಆಯ್ಕೆಮಾಡಿ.',
      tellMore: 'ಇನ್ನಷ್ಟು ತಿಳಿಸಿ (ಐಚ್ಛಿಕ)',
      addComment: 'ಅಭಿಪ್ರಾಯ ಸೇರಿಸಿ (ಐಚ್ಛಿಕ)',
      comment: 'ಅಭಿಪ್ರಾಯ (ಐಚ್ಛಿಕ)',
      a_guards: 'ಗಾರ್ಡ್‌ಗಳು ಮತ್ತು ಮೇಲ್ವಿಚಾರಕರು',
      a_vacancies: 'ಖಾಲಿ ಹುದ್ದೆಗಳು ಮತ್ತು ಓವರ್‌ಟೈಮ್',
      a_incidents: 'ಘಟನೆಗಳ ನಿರ್ವಹಣೆ',
      a_operations: 'ಕಾರ್ಯಾಚರಣೆ ತಂಡ',
      a_training: 'ತರಬೇತಿ',
      a_night: 'ರಾತ್ರಿ ತಪಾಸಣೆ',
      a_documentation: 'ದಾಖಲೆಗಳು ಮತ್ತು ವರದಿಗಳು',
      a_other: 'ಬೇರೆ ಏನಾದರೂ',
      callMe: 'ದಯವಿಟ್ಟು ನನಗೆ ಕರೆ ಮಾಡಿ',
      callOnFile: '{d} ರಲ್ಲಿ ಕೊನೆಗೊಳ್ಳುವ ಸಂಖ್ಯೆಗೆ ನಾವು ಕರೆ ಮಾಡುತ್ತೇವೆ.',
      otherNumber: 'ಬೇರೆ ಸಂಖ್ಯೆ ನೀಡಿ',
      phone: 'ಫೋನ್ ಸಂಖ್ಯೆ',
      send: 'ಪ್ರತಿಕ್ರಿಯೆ ಕಳುಹಿಸಿ',
      sending: 'ಕಳುಹಿಸಲಾಗುತ್ತಿದೆ…',
      savingNow: 'ನಿಮ್ಮ ಪ್ರತಿಕ್ರಿಯೆಯನ್ನು ಕಳುಹಿಸಲಾಗುತ್ತಿದೆ…',
      notSent: 'ನಿಮ್ಮ ಪ್ರತಿಕ್ರಿಯೆ ಕಳುಹಿಸಲಾಗಲಿಲ್ಲ.',
      pickRating: 'ದಯವಿಟ್ಟು ಮೊದಲು ರೇಟಿಂಗ್ ಆಯ್ಕೆಮಾಡಿ.',
      badPhone: 'ನಾವು ಕರೆ ಮಾಡಬಹುದಾದ ಫೋನ್ ಸಂಖ್ಯೆಯನ್ನು ನಮೂದಿಸಿ, ಉದಾಹರಣೆ 98450 12345.',
      thanks: 'ನಿಮ್ಮ ಪ್ರತಿಕ್ರಿಯೆಗೆ ಧನ್ಯವಾದಗಳು',
      received: 'ನಿಮ್ಮ ಪ್ರತಿಕ್ರಿಯೆಯನ್ನು ಯಶಸ್ವಿಯಾಗಿ ಸಲ್ಲಿಸಲಾಗಿದೆ.',
      sorry: 'ತೊಂದರೆಗಾಗಿ ಕ್ಷಮಿಸಿ. ನಮ್ಮ ತಂಡ {h} ಗಂಟೆಗಳ ಒಳಗೆ ನಿಮಗೆ ಕರೆ ಮಾಡಿ ಮುಂದಿನ ಕ್ರಮಗಳ ಬಗ್ಗೆ ಚರ್ಚಿಸುತ್ತದೆ.',
      change: 'ನನ್ನ ಪ್ರತಿಕ್ರಿಯೆ ಬದಲಿಸಿ',
      urgentQ: 'ತುರ್ತು ಭದ್ರತಾ ಸಮಸ್ಯೆಯೇ?',
      callP: '{p} ಗೆ ಕರೆ ಮಾಡಿ',
      or: 'ಅಥವಾ',
      reportHere: 'ಇಲ್ಲಿ ತಿಳಿಸಿ',
      privacy: 'ನಿಮ್ಮ ಉತ್ತರಗಳನ್ನು ನಮ್ಮ ಸೇವೆಯನ್ನು ಸುಧಾರಿಸಲು ಮಾತ್ರ ಬಳಸಲಾಗುತ್ತದೆ ಮತ್ತು {d} ದಿನಗಳವರೆಗೆ ಇರಿಸಲಾಗುತ್ತದೆ.',
      urgentTitle: 'ತುರ್ತು ಭದ್ರತಾ ಸಮಸ್ಯೆಯನ್ನು ತಿಳಿಸಿ',
      fastest: 'ಅತಿ ವೇಗದ ಮಾರ್ಗ ಕರೆ ಮಾಡುವುದು:',
      callNow: 'ಈಗಲೇ {p} ಗೆ ಕರೆ ಮಾಡಿ',
      orTell: 'ಅಥವಾ ಇಲ್ಲಿ ತಿಳಿಸಿ, ನಾವು ತಕ್ಷಣ ನಮ್ಮ ತಂಡಕ್ಕೆ ತಿಳಿಸುತ್ತೇವೆ.',
      whichSite: 'ಯಾವ ಸ್ಥಳ?',
      happening: 'ಏನು ನಡೆಯುತ್ತಿದೆ?',
      callBack: 'ನಿಮಗೆ ಮರಳಿ ಕರೆ ಮಾಡಲು ಸಂಖ್ಯೆ',
      callBackHint: '{d} ರಲ್ಲಿ ಕೊನೆಗೊಳ್ಳುವ ಸಂಖ್ಯೆ ಬಳಸಲು ಖಾಲಿ ಬಿಡಿ.',
      sendNow: 'ಈಗಲೇ ಕಳುಹಿಸಿ',
      describe: 'ದಯವಿಟ್ಟು ಸಮಸ್ಯೆಯನ್ನು ವಿವರಿಸಿ.',
      urgentSentTitle: 'ನಿಮ್ಮ ವರದಿಯನ್ನು ಕಳುಹಿಸಲಾಗಿದೆ',
      urgentSent: 'ನಮ್ಮ ತಂಡಕ್ಕೆ ತಿಳಿಸಲಾಗಿದೆ, ಅವರು ನಿಮಗೆ ಮರಳಿ ಕರೆ ಮಾಡುತ್ತಾರೆ.',
      stillCall: 'ಕಾಯಲು ಸಾಧ್ಯವಿಲ್ಲದಿದ್ದರೆ {p} ಗೆ ಕರೆ ಮಾಡಿ.',
      back: 'ಪ್ರತಿಕ್ರಿಯೆಗೆ ಹಿಂತಿರುಗಿ',
      closedTitle: 'ಈ ಪ್ರತಿಕ್ರಿಯೆ ಸುತ್ತು ಮುಕ್ತಾಯವಾಗಿದೆ',
      closed: 'ಧನ್ಯವಾದಗಳು. ಏನಾದರೂ ಗಮನಿಸಬೇಕಿದ್ದರೆ ದಯವಿಟ್ಟು ನಮಗೆ ತಿಳಿಸಿ.',
      callOffice: '{p} ಗೆ ಕರೆ ಮಾಡಿ.',
      badLinkTitle: 'ಈ ಲಿಂಕ್ ಮಾನ್ಯವಾಗಿಲ್ಲ',
      badLink: 'ದಯವಿಟ್ಟು ನಮ್ಮ ಇತ್ತೀಚಿನ ಇಮೇಲ್‌ನಲ್ಲಿರುವ ಲಿಂಕ್ ಬಳಸಿ.',
      busy: 'ಹಲವು ಬಾರಿ ಪ್ರಯತ್ನಿಸಲಾಗಿದೆ. ದಯವಿಟ್ಟು ಕೆಲವು ನಿಮಿಷ ಕಾದು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
      server: 'ಏನೋ ತಪ್ಪಾಗಿದೆ. ದಯವಿಟ್ಟು ಒಂದು ನಿಮಿಷದ ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
      offline: 'ಇಂಟರ್ನೆಟ್ ಸಂಪರ್ಕವಿಲ್ಲ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
      tryAgain: 'ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ',
      noLinkTitle: 'ದಯವಿಟ್ಟು ನಿಮ್ಮ ಪ್ರತಿಕ್ರಿಯೆ ಲಿಂಕ್ ಬಳಸಿ',
      noLink: 'ಪ್ರತಿಕ್ರಿಯೆ ನೀಡಲು ನಮ್ಮ ಇಮೇಲ್‌ನಲ್ಲಿರುವ ಲಿಂಕ್ ತೆರೆಯಿರಿ.',
      noLinkWhy: 'ಪ್ರತಿ ಗ್ರಾಹಕರಿಗೆ ಇಮೇಲ್ ಮೂಲಕ ವೈಯಕ್ತಿಕ ಲಿಂಕ್ ಬರುತ್ತದೆ, ಹೀಗಾಗಿ ಅವರ ಸ್ಥಳಗಳ ಬಗ್ಗೆ ಅವರು ಮಾತ್ರ ಉತ್ತರಿಸಬಹುದು.',
      test: 'ಪರೀಕ್ಷಾ ಲಿಂಕ್: ಉತ್ತರಗಳನ್ನು ಪರೀಕ್ಷಾ ಮಾಹಿತಿಯಾಗಿ ಉಳಿಸಲಾಗುತ್ತದೆ.',
      fixedQ: '{unit} ನಲ್ಲಿನ ಸಮಸ್ಯೆ ಈಗ ಸರಿಯಾಗಿದೆಯೇ?',
      reported: 'ನೀವು {date} ರಂದು ನಮಗೆ ತಿಳಿಸಿದ್ದೀರಿ.',
      yes: 'ಹೌದು, ಸರಿಯಾಗಿದೆ',
      no: 'ಇಲ್ಲ, ಇನ್ನೂ ಇಲ್ಲ',
      stillWrong: 'ಇನ್ನೂ ಏನು ಸರಿಯಾಗಿಲ್ಲ? (ಐಚ್ಛಿಕ)',
      sendAnswer: 'ಉತ್ತರ ಕಳುಹಿಸಿ',
      pickAnswer: 'ದಯವಿಟ್ಟು ಹೌದು ಅಥವಾ ಇಲ್ಲ ಆಯ್ಕೆಮಾಡಿ.',
      confirmYes: 'ಖಚಿತಪಡಿಸಿದ್ದಕ್ಕೆ ಧನ್ಯವಾದಗಳು. ಈ ಸಮಸ್ಯೆಯನ್ನು ಮುಕ್ತಾಯಗೊಳಿಸಿದ್ದೇವೆ.',
      confirmNo: 'ತಿಳಿಸಿದ್ದಕ್ಕೆ ಧನ್ಯವಾದಗಳು. ಇದನ್ನು ಮತ್ತೆ ತೆರೆದಿದ್ದೇವೆ, ನಮ್ಮ ತಂಡ ನಿಮಗೆ ಕರೆ ಮಾಡುತ್ತದೆ.',
      already: 'ನಿಮ್ಮ ಉತ್ತರ ಈಗಾಗಲೇ ನಮಗೆ ತಲುಪಿದೆ. ಧನ್ಯವಾದಗಳು.',
      issueClosed: 'ಈ ಸಮಸ್ಯೆ ಮುಕ್ತಾಯವಾಗಿದೆ. ಧನ್ಯವಾದಗಳು.',
      stillWorking: 'ನಮ್ಮ ತಂಡ ಈ ಸಮಸ್ಯೆಯ ಮೇಲೆ ಇನ್ನೂ ಕೆಲಸ ಮಾಡುತ್ತಿದೆ. ಸರಿಯಾದ ನಂತರ ನಿಮ್ಮನ್ನು ಕೇಳುತ್ತೇವೆ.',
      stopTitle: 'ಪ್ರತಿಕ್ರಿಯೆ ಇಮೇಲ್‌ಗಳನ್ನು ನಿಲ್ಲಿಸಿ',
      stopLine: 'ಇನ್ನು ಮುಂದೆ ನಿಮಗೆ ನಮ್ಮ ಪ್ರತಿಕ್ರಿಯೆ ಇಮೇಲ್‌ಗಳು ಬರುವುದಿಲ್ಲ.',
      stopService: 'ಇದರಿಂದ ನಿಮ್ಮ ಭದ್ರತಾ ಸೇವೆಯ ಮೇಲೆ ಯಾವುದೇ ಪರಿಣಾಮವಿಲ್ಲ.',
      stopBtn: 'ಇಮೇಲ್‌ಗಳನ್ನು ನಿಲ್ಲಿಸಿ',
      feedbackInstead: 'ಬದಲಿಗೆ ಪ್ರತಿಕ್ರಿಯೆ ನೀಡಿ',
      stopDoneTitle: 'ಇಮೇಲ್‌ಗಳನ್ನು ನಿಲ್ಲಿಸಲಾಗಿದೆ',
      stopDone: 'ಇನ್ನು ಮುಂದೆ ನಿಮಗೆ ನಮ್ಮ ಪ್ರತಿಕ್ರಿಯೆ ಇಮೇಲ್‌ಗಳು ಬರುವುದಿಲ್ಲ. ಇದರಿಂದ ನಿಮ್ಮ ಭದ್ರತಾ ಸೇವೆಯ ಮೇಲೆ ಯಾವುದೇ ಪರಿಣಾಮವಿಲ್ಲ.',
      stopAlready: 'ಇಮೇಲ್‌ಗಳನ್ನು ಈಗಾಗಲೇ ನಿಲ್ಲಿಸಲಾಗಿದೆ'
    }
  };

  var AREAS = ['guards', 'vacancies', 'incidents', 'operations', 'training', 'night', 'documentation', 'other'];
  // Simple line icons for the message screens.
  var ICONS = { ok: 'M5 12.5l4.5 4.5L19 7.5', info: 'M12 10.5v6M12 7.25v.01', warn: 'M12 6.5v7M12 17.25v.01' };
  // Coloured faces on the rating tiles, from Excellent (4) to Poor (1), as in the plan's mock-up.
  var FACES = {
    4: { fill: '#6fd49a', mouth: 'M10 18.2h12a6 6 0 0 1-12 0z', open: true },
    3: { fill: '#d5f0a2', mouth: 'M11 19.5c1.4 1.9 3.1 2.8 5 2.8s3.6-.9 5-2.8' },
    2: { fill: '#fce39a', mouth: 'M11.5 21h9' },
    1: { fill: '#f8c4c4', mouth: 'M11 23c1.4-1.9 3.1-2.8 5-2.8s3.6.9 5 2.8' }
  };
  var SCORE = { Excellent: 4, Good: 3, Average: 2, Poor: 1 };

  var app = document.getElementById('app');
  var q = params();
  var S = {
    lang: initialLang(),
    view: 'loading',
    t: /^L[0-9a-f]{32}$/.test(q.t || '') ? q.t : '',
    c: /^K[0-9a-f]{32}$/.test(q.c || '') ? q.c : '',
    info: null,
    answers: {},
    callMe: false,
    otherPhone: false,
    phone: '',
    urgent: { code: '', text: '', phone: '' },
    confirm: { info: null, answer: q.a === 'yes' || q.a === 'no' ? q.a : '', comment: '', result: '' },
    errCode: '',
    msg: '',
    sending: false,
    saving: false,
    saveNo: 0,
    saveQueue: null,
    saveError: '',
    justStopped: false,
    low: false
  };

  // ------------------------------------------------------------------ helpers
  function params() {
    var out = {};
    var s = window.location.search.replace(/^\?/, '');
    if (!s) return out;
    s.split('&').forEach(function (pair) {
      var i = pair.indexOf('=');
      var k = i < 0 ? pair : pair.slice(0, i);
      var v = i < 0 ? '' : pair.slice(i + 1);
      try { out[decodeURIComponent(k)] = decodeURIComponent(v.replace(/\+/g, ' ')); } catch (e) { /* ignore a broken pair */ }
    });
    return out;
  }
  function initialLang() {
    var saved = '';
    try { saved = window.localStorage.getItem('lang') || ''; } catch (e) { saved = ''; }
    return saved === 'kn' ? 'kn' : 'en';
  }
  function t(key, vars) {
    var s = (T[S.lang] && T[S.lang][key]) || T.en[key] || key;
    return s.replace(/\{(\w+)\}/g, function (m, k) { return vars && vars[k] !== undefined ? String(vars[k]) : ''; });
  }
  function el(tag, props, kids) {
    var n = document.createElement(tag);
    if (props) {
      Object.keys(props).forEach(function (k) {
        var v = props[k];
        if (v === null || v === undefined || v === false) return;
        if (k === 'text') n.textContent = String(v);
        else if (k === 'class') n.className = v;
        else if (k === 'value') n.value = v;
        else if (k === 'checked') n.checked = Boolean(v);
        else if (k.indexOf('on') === 0) n.addEventListener(k.slice(2), v);
        else n.setAttribute(k, v === true ? '' : String(v));
      });
    }
    (kids || []).forEach(function (c) {
      if (c === null || c === undefined || c === false || c === '') return;
      n.appendChild(typeof c === 'object' ? c : document.createTextNode(String(c)));
    });
    return n;
  }
  // keep: the request carries on even if the client closes the page straight after sending.
  function api(body, keep) {
    return fetch('/api', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'omit',
      cache: 'no-store',
      keepalive: Boolean(keep)
    }).then(function (r) {
      return r.json();
    }).then(function (j) {
      return j && typeof j === 'object' ? j : { ok: false, error: 'server' };
    }).catch(function () {
      return { ok: false, error: navigator.onLine === false ? 'offline' : 'server' };
    });
  }
  function errText(code) {
    if (code === 'busy') return t('busy');
    if (code === 'offline') return t('offline');
    if (code === 'phone') return t('badPhone');
    if (code === 'empty') return t('pickRating');
    return t('server');
  }
  function digits(v) { return String(v || '').replace(/\D/g, ''); }
  function phoneOk(v) { var d = digits(v); return d.length >= 8 && d.length <= 13; }
  function go(view) {
    S.view = view;
    S.msg = '';
    render();
    window.scrollTo(0, 0);
  }

  // ------------------------------------------------------------------ start
  document.getElementById('lang').addEventListener('click', function () {
    S.lang = S.lang === 'kn' ? 'en' : 'kn';
    try { window.localStorage.setItem('lang', S.lang); } catch (e) { /* private mode */ }
    render();
  });

  if (S.c) {
    api({ action: 'confirmLoad', c: S.c }).then(function (res) {
      if (!res.ok) { S.errCode = res.error; return go('error'); }
      S.confirm.info = res;
      go('confirm');
    });
  } else if (S.t) {
    api({ action: 'load', t: S.t, stop: q.stop === '1' }).then(function (res) {
      if (!res.ok) { S.errCode = res.error; return go('error'); }
      S.info = res;
      res.units.forEach(function (u) {
        S.answers[u.code] = { rating: SCORE[u.rating] || 0, before: Boolean(SCORE[u.rating]), areas: {}, comment: '', open: false };
      });
      var r = Number(q.r);
      if (res.units.length === 1 && r >= 1 && r <= 4) S.answers[res.units[0].code].rating = r;
      S.urgent.code = res.units.length ? res.units[0].code : '';
      go(q.stop === '1' ? 'stop' : q.urgent === '1' ? 'urgent' : res.closed ? 'closed' : 'form');
    });
  } else {
    S.view = 'nolink';
    render();
  }

  // ------------------------------------------------------------------ views
  function render() {
    document.documentElement.lang = S.lang;
    document.getElementById('tagline').textContent = t('tagline');
    var btn = document.getElementById('lang');
    btn.textContent = S.lang === 'kn' ? 'English' : 'ಕನ್ನಡ';
    btn.setAttribute('lang', S.lang === 'kn' ? 'en' : 'kn');
    var focusId = document.activeElement && document.activeElement.id;
    app.textContent = '';
    var v = S.view;
    if (v === 'loading') app.appendChild(loadingView());
    else if (v === 'nolink') app.appendChild(message('info', t('noLinkTitle'), [t('noLink'), t('noLinkWhy')]));
    else if (v === 'error') app.appendChild(errorView());
    else if (v === 'closed') closedView();
    else if (v === 'form') formView();
    else if (v === 'thanks') thanksView();
    else if (v === 'urgent') urgentView();
    else if (v === 'urgentDone') urgentDoneView();
    else if (v === 'confirm') confirmView();
    else if (v === 'confirmDone') confirmDoneView();
    else if (v === 'stop') stopView();
    else if (v === 'stopDone') stopDoneView();
    if (focusId) {
      var f = document.getElementById(focusId);
      if (f) f.focus();
    }
  }

  function face(r) {
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 32 32');
    svg.setAttribute('class', 'face');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    var f = FACES[r];
    var ink = '#1f2933';
    var parts = [
      ['circle', { cx: 16, cy: 16, r: 14, fill: f.fill, stroke: ink, 'stroke-width': 1.5 }],
      ['circle', { cx: 11.5, cy: 12.8, r: 1.7, fill: ink }],
      ['circle', { cx: 20.5, cy: 12.8, r: 1.7, fill: ink }],
      ['path', f.open ?
        { d: f.mouth, fill: '#ffffff', stroke: ink, 'stroke-width': 1.5, 'stroke-linejoin': 'round' } :
        { d: f.mouth, fill: 'none', stroke: ink, 'stroke-width': 1.8, 'stroke-linecap': 'round' }]
    ];
    parts.forEach(function (p) {
      var n = document.createElementNS(ns, p[0]);
      Object.keys(p[1]).forEach(function (k) { n.setAttribute(k, String(p[1][k])); });
      svg.appendChild(n);
    });
    return svg;
  }

  function icon(kind) {
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    var path = document.createElementNS(ns, 'path');
    path.setAttribute('d', ICONS[kind] || ICONS.info);
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', '2.4');
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('stroke-linejoin', 'round');
    svg.appendChild(path);
    return el('div', { class: 'icon' + (kind === 'ok' ? ' ok' : '') }, [svg]);
  }

  // A centred card with an icon, a title, lines of text and optional buttons.
  function message(kind, title, lines, actions, cls) {
    var kids = [icon(kind), el('h1', { text: title })];
    (lines || []).forEach(function (l) {
      if (l) kids.push(typeof l === 'string' ? el('p', { text: l }) : l);
    });
    if (actions && actions.length) kids.push(el('div', { class: 'actions' }, actions));
    return el('div', { class: 'card msg' + (cls ? ' ' + cls : '') }, kids);
  }

  function errorView() {
    if (S.errCode === 'link') return message('warn', t('badLinkTitle'), [t('badLink')]);
    return message('warn', errText(S.errCode), [], [
      el('button', { class: 'btn', type: 'button', text: t('tryAgain'), onclick: function () { window.location.reload(); } })
    ]);
  }

  function testNote() {
    return el('p', { class: 'note', text: t('test') });
  }

  function withTestNote(card, test) {
    if (test) card.insertBefore(testNote(), card.firstChild);
    return card;
  }

  function urgentLine() {
    var i = S.info || {};
    return el('div', { class: 'foot' }, [
      el('p', null, [
        t('urgentQ') + ' ',
        i.urgentPhone ? el('a', { href: 'tel:' + digits(i.urgentPhone), text: t('callP', { p: i.urgentPhone }) }) : null,
        i.urgentPhone ? ' ' + t('or') + ' ' : '',
        el('button', { class: 'link', type: 'button', text: t('reportHere'), onclick: function () { go('urgent'); } })
      ])
    ]);
  }

  function privacyLine() {
    var i = S.info || {};
    return el('p', { class: 'fine', text: t('privacy', { d: i.keepDays || 90 }) });
  }

  function closedView() {
    var i = S.info;
    var lines = [t('closed')].concat(i.officePhone ? [t('callOffice', { p: i.officePhone })] : []);
    app.appendChild(withTestNote(message('info', t('closedTitle'), lines), i.test));
    app.appendChild(urgentLine());
  }

  // Grey shapes where the question and the faces will be, the same as the page shows before the script runs.
  function loadingView() {
    var tiles = S.t && q.stop !== '1' && q.urgent !== '1';
    return el('div', { class: 'card', 'aria-busy': 'true' }, [
      el('p', { class: 'vh', text: t('loading') }),
      el('div', { class: 'sk sk-title' }),
      el('div', { class: 'sk sk-line' }),
      tiles ? el('div', { class: 'sk-tiles' }, [0, 1, 2, 3].map(function () { return el('div', { class: 'sk sk-tile' }); }))
        : el('div', { class: 'sk sk-block' })
    ]);
  }

  function formView() {
    var i = S.info;
    var single = i.units.length === 1;
    var any = false;
    var before = false;
    i.units.forEach(function (u) {
      var a = S.answers[u.code];
      if (a.rating) any = true;
      if (a.before) before = true;
    });
    var kids = [];
    if (i.test) kids.push(testNote());
    kids.push(el('h1', { text: single ? t('qOne', { unit: i.units[0].name }) : t('qMany', { n: i.units.length }) }));
    kids.push(el('p', { class: 'lead', text: t('lead') + (single ? '' : ' ' + t('rateEach')) }));
    if (before) kids.push(el('p', { class: 'note', text: t('answeredBefore') }));
    i.units.forEach(function (u, idx) {
      kids.push(unitSection(u, idx, S.answers[u.code], single));
    });
    kids.push(callSection());
    if (S.saveError) kids.push(el('div', { class: 'error', role: 'alert', text: S.saveError }));
    if (S.msg) kids.push(el('div', { class: 'error', role: 'alert', text: S.msg }));
    kids.push(el('div', { class: 'actions' }, [el('button', {
      class: 'btn', type: 'button', id: 'send', disabled: !any || S.sending,
      text: S.sending ? t('sending') : t('send'), onclick: submit
    })]));
    kids.push(privacyLine());
    app.appendChild(el('div', { class: 'card' }, kids));
    app.appendChild(urgentLine());
  }

  function unitSection(u, idx, a, single) {
    var name = 'rate' + idx;
    var scale = el('div', { class: 'scale' }, [4, 3, 2, 1].map(function (r) {
      var id = name + '-' + r;
      return el('div', { class: 'opt' }, [
        el('input', {
          type: 'radio', name: name, id: id, value: r, checked: a.rating === r,
          onchange: function () { a.rating = r; S.msg = ''; render(); }
        }),
        el('label', { for: id }, [face(r), el('span', { text: t('r' + r) })])
      ]);
    }));
    var kids = [el('fieldset', null, [
      el('legend', { text: u.name, class: single ? 'vh' : '' }),
      scale
    ])];
    if (a.rating && a.rating <= 2) {
      kids.push(el('div', { class: 'more' }, [
        el('h2', { text: t('whatAttention') }),
        el('p', { class: 'hint', text: t('tickAll') }),
        el('div', { class: 'areas' }, AREAS.map(function (k) {
          var id = 'area' + idx + '-' + k;
          return el('div', { class: 'chip' }, [
            el('input', {
              type: 'checkbox', id: id, checked: Boolean(a.areas[k]),
              onchange: function (e) { if (e.target.checked) a.areas[k] = true; else delete a.areas[k]; }
            }),
            el('label', { for: id, text: t('a_' + k) })
          ]);
        })),
        commentField(idx, a, t('tellMore'))
      ]));
    } else if (a.rating) {
      kids.push(el('div', { class: 'more' }, [a.open || a.comment ? commentField(idx, a, t('comment')) :
        el('button', { class: 'link', type: 'button', text: t('addComment'), onclick: function () { a.open = true; render(); } })]));
    }
    return el('div', { class: 'section' }, kids);
  }

  function commentField(idx, a, label) {
    var id = 'comment' + idx;
    return el('div', { class: 'field' }, [
      el('label', { for: id, text: label }),
      el('textarea', { id: id, maxlength: '1000', value: a.comment, oninput: function (e) { a.comment = e.target.value; } })
    ]);
  }

  function callSection() {
    var i = S.info;
    var kids = [el('label', { class: 'cb', for: 'callme' }, [
      el('input', { type: 'checkbox', id: 'callme', checked: S.callMe, onchange: function (e) { S.callMe = e.target.checked; render(); } }),
      el('span', null, [el('strong', { text: t('callMe') })])
    ])];
    if (S.callMe) {
      if (i.phoneOnFile && !S.otherPhone) {
        kids.push(el('p', { class: 'hint' }, [
          t('callOnFile', { d: i.phoneOnFile }) + ' ',
          el('button', { class: 'link', type: 'button', text: t('otherNumber'), onclick: function () { S.otherPhone = true; render(); } })
        ]));
      } else {
        kids.push(el('div', { class: 'field' }, [
          el('label', { for: 'phone', text: t('phone') }),
          el('input', {
            type: 'tel', id: 'phone', inputmode: 'tel', autocomplete: 'tel', maxlength: '20', value: S.phone,
            oninput: function (e) { S.phone = e.target.value; }
          })
        ]));
      }
    }
    return el('div', { class: 'section' }, kids);
  }

  function submit() {
    var i = S.info;
    var answers = [];
    var low = false;
    i.units.forEach(function (u) {
      var a = S.answers[u.code];
      if (!a.rating) return;
      if (a.rating <= 2) low = true;
      answers.push({
        code: u.code,
        rating: a.rating,
        areas: a.rating <= 2 ? AREAS.filter(function (k) { return a.areas[k]; }) : [],
        comment: String(a.comment || '').trim()
      });
    });
    if (!answers.length) { S.msg = t('pickRating'); return render(); }
    var phone = '';
    if (S.callMe && (S.otherPhone || !i.phoneOnFile)) {
      if (!phoneOk(S.phone)) { S.msg = t('badPhone'); return render(); }
      phone = digits(S.phone);
    }
    // The thank-you shows at once and the answer is saved in the background, one save after another. The page
    // says "Sending your feedback…" until the save is confirmed. If it fails, the form comes back with the
    // answers still filled in and a message, so the client can send again.
    var payload = { action: 'submit', t: S.t, answers: answers, callMe: S.callMe, phone: phone };
    var mine = ++S.saveNo;
    S.low = low || S.callMe;
    S.saving = true;
    S.saveError = '';
    go('thanks');
    S.saveQueue = (S.saveQueue || Promise.resolve()).then(function () { return save(payload, 0); }).then(function (res) {
      if (mine !== S.saveNo) return;
      S.saving = false;
      if (res.ok) {
        answers.forEach(function (x) { S.answers[x.code].before = true; });
        if (S.view === 'thanks') render();
        return;
      }
      if (res.error === 'closed') return go('closed');
      if (res.error === 'link') { S.errCode = 'link'; return go('error'); }
      S.saveError = t('notSent') + ' ' + errText(res.error);
      if (S.view === 'thanks') go('form');
    });
  }

  // One more try after a short wait if the connection or the server had a problem.
  function save(payload, tries) {
    return api(payload, true).then(function (res) {
      if (res.ok || tries >= 1 || (res.error !== 'server' && res.error !== 'offline')) return res;
      return new Promise(function (done) { setTimeout(done, 2500); }).then(function () { return save(payload, tries + 1); });
    });
  }

  function thanksView() {
    var i = S.info;
    var lines = [];
    if (S.low) lines.push(t('sorry', { h: i.caseHours || 48 }));
    if (S.saving) lines.push(el('p', { class: 'saving', role: 'status', text: t('savingNow') }));
    else if (!S.low) lines.push(t('received'));
    var card = withTestNote(message('ok', t('thanks'), lines, [
      el('button', { class: 'btn plain', type: 'button', text: t('change'), onclick: function () { go('form'); } })
    ], 'done'), i.test);
    card.setAttribute('data-saved', S.saving ? 'no' : 'yes');
    app.appendChild(card);
    app.appendChild(urgentLine());
  }

  function urgentView() {
    var i = S.info;
    var u = S.urgent;
    var kids = [];
    if (i.test) kids.push(testNote());
    kids.push(el('h1', { text: t('urgentTitle') }));
    if (i.urgentPhone) {
      kids.push(el('p', { class: 'lead', text: t('fastest') }));
      kids.push(el('div', { class: 'actions tight' }, [
        el('a', { class: 'btn call', href: 'tel:' + digits(i.urgentPhone), text: t('callNow', { p: i.urgentPhone }) })
      ]));
    }
    var form = [el('p', { class: 'q', text: t('orTell') })];
    if (i.units.length > 1) {
      form.push(el('div', { class: 'field' }, [
        el('label', { for: 'usite', text: t('whichSite') }),
        el('select', { id: 'usite', onchange: function (e) { u.code = e.target.value; } }, i.units.map(function (x) {
          var o = el('option', { value: x.code, text: x.name });
          if (x.code === u.code) o.selected = true;
          return o;
        }))
      ]));
    }
    form.push(el('div', { class: 'field' }, [
      el('label', { for: 'utext', text: t('happening') }),
      el('textarea', { id: 'utext', maxlength: '1000', value: u.text, oninput: function (e) { u.text = e.target.value; } })
    ]));
    form.push(el('div', { class: 'field' }, [
      el('label', { for: 'uphone', text: t('callBack') }),
      i.phoneOnFile ? el('p', { class: 'hint', text: t('callBackHint', { d: i.phoneOnFile }) }) : null,
      el('input', { type: 'tel', id: 'uphone', inputmode: 'tel', autocomplete: 'tel', maxlength: '20', value: u.phone,
        oninput: function (e) { u.phone = e.target.value; } })
    ]));
    if (S.msg) form.push(el('div', { class: 'error', role: 'alert', text: S.msg }));
    form.push(el('div', { class: 'actions' }, [el('button', { class: 'btn', type: 'button', id: 'usend', disabled: S.sending,
      text: S.sending ? t('sending') : t('sendNow'), onclick: sendUrgent })]));
    kids.push(el('div', { class: 'section' }, form));
    app.appendChild(el('div', { class: 'card' }, kids));
    if (!i.closed) {
      app.appendChild(el('div', { class: 'foot' }, [el('p', null, [
        el('button', { class: 'link', type: 'button', text: t('back'), onclick: function () { go('form'); } })
      ])]));
    }
  }

  function sendUrgent() {
    var i = S.info;
    var u = S.urgent;
    if (!String(u.text).trim()) { S.msg = t('describe'); return render(); }
    if (digits(u.phone) && !phoneOk(u.phone)) { S.msg = t('badPhone'); return render(); }
    if (!digits(u.phone) && !i.phoneOnFile) { S.msg = t('badPhone'); return render(); }
    S.sending = true;
    S.msg = '';
    render();
    api({ action: 'urgent', t: S.t, code: u.code, text: String(u.text).trim(), phone: digits(u.phone) }).then(function (res) {
      S.sending = false;
      if (res.ok) return go('urgentDone');
      if (res.error === 'link') { S.errCode = 'link'; return go('error'); }
      S.msg = errText(res.error);
      render();
    });
  }

  function urgentDoneView() {
    var i = S.info;
    var lines = [t('urgentSent')];
    if (i.urgentPhone) lines.push(el('p', null, [el('a', { href: 'tel:' + digits(i.urgentPhone), text: t('stillCall', { p: i.urgentPhone }) })]));
    var actions = i.closed ? [] : [el('button', { class: 'btn plain', type: 'button', text: t('back'), onclick: function () { go('form'); } })];
    app.appendChild(withTestNote(message('ok', t('urgentSentTitle'), lines, actions, 'done'), i.test));
  }

  // Unsubscribe: opening the link from the email changes nothing (email scanners open links); only the button does.
  function stopView() {
    var i = S.info;
    if (i.stopped) return stopDoneView();
    var lines = [t('stopLine'), t('stopService')];
    if (S.msg) lines.push(el('div', { class: 'error', role: 'alert', text: S.msg }));
    var actions = [el('button', { class: 'btn', type: 'button', id: 'stopbtn', disabled: S.sending,
      text: S.sending ? t('sending') : t('stopBtn'), onclick: sendStop })];
    if (!i.closed) {
      actions.push(el('button', { class: 'btn plain', type: 'button', text: t('feedbackInstead'), onclick: function () { go('form'); } }));
    }
    app.appendChild(withTestNote(message('info', t('stopTitle'), lines, actions), i.test));
  }

  function sendStop() {
    S.sending = true;
    S.msg = '';
    render();
    api({ action: 'stop', t: S.t }).then(function (res) {
      S.sending = false;
      if (res.ok) {
        S.justStopped = true;
        S.info.stopped = true;
        return go('stopDone');
      }
      if (res.error === 'link') { S.errCode = 'link'; return go('error'); }
      S.msg = errText(res.error);
      render();
    });
  }

  function stopDoneView() {
    var i = S.info;
    var lines = [t('stopDone')].concat(i.officePhone ? [t('callOffice', { p: i.officePhone })] : []);
    app.appendChild(withTestNote(message('ok', S.justStopped ? t('stopDoneTitle') : t('stopAlready'), lines, [], 'done'), i.test));
    app.appendChild(urgentLine());
  }

  function confirmView() {
    var c = S.confirm;
    var info = c.info;
    if (!info.canAnswer) {
      var line = info.answered ? t('already') : info.status === 'Closed' ? t('issueClosed') : t('stillWorking');
      app.appendChild(message('info', info.unit, [line].concat(info.officePhone ? [t('callOffice', { p: info.officePhone })] : [])));
      return;
    }
    var kids = [el('h1', { text: t('fixedQ', { unit: info.unit }) })];
    if (info.opened) kids.push(el('p', { class: 'lead', text: t('reported', { date: info.opened }) }));
    var sec = [el('div', { class: 'two', role: 'group' }, [
      el('button', { class: 'btn plain', type: 'button', id: 'cyes', 'aria-pressed': String(c.answer === 'yes'),
        text: t('yes'), onclick: function () { c.answer = 'yes'; S.msg = ''; render(); } }),
      el('button', { class: 'btn plain', type: 'button', id: 'cno', 'aria-pressed': String(c.answer === 'no'),
        text: t('no'), onclick: function () { c.answer = 'no'; S.msg = ''; render(); } })
    ])];
    if (c.answer === 'no') {
      sec.push(el('div', { class: 'field' }, [
        el('label', { for: 'cnote', text: t('stillWrong') }),
        el('textarea', { id: 'cnote', maxlength: '500', value: c.comment, oninput: function (e) { c.comment = e.target.value; } })
      ]));
    }
    if (S.msg) sec.push(el('div', { class: 'error', role: 'alert', text: S.msg }));
    sec.push(el('div', { class: 'actions' }, [el('button', { class: 'btn', type: 'button', id: 'csend', disabled: !c.answer || S.sending,
      text: S.sending ? t('sending') : t('sendAnswer'), onclick: sendConfirm })]));
    kids.push(el('div', { class: 'section' }, sec));
    app.appendChild(el('div', { class: 'card' }, kids));
  }

  function sendConfirm() {
    var c = S.confirm;
    if (!c.answer) { S.msg = t('pickAnswer'); return render(); }
    S.sending = true;
    S.msg = '';
    render();
    api({ action: 'confirm', c: S.c, answer: c.answer, comment: String(c.comment || '').trim() }).then(function (res) {
      S.sending = false;
      if (res.ok) {
        c.result = res.already ? 'already' : res.answer;
        return go('confirmDone');
      }
      if (res.error === 'link') { S.errCode = 'link'; return go('error'); }
      S.msg = errText(res.error);
      render();
    });
  }

  function confirmDoneView() {
    var c = S.confirm;
    var text = c.result === 'yes' ? t('confirmYes') : c.result === 'no' ? t('confirmNo') : t('already');
    app.appendChild(message(c.result === 'no' ? 'info' : 'ok', t('thanks'), [text], [], 'done'));
  }
})();
