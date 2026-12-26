/**
 * Privacy policy and terms in simple words. They describe what this app really
 * does; change them together with the app, and raise TERMS_VERSION in
 * backend/app/core/constants.py so that everybody is asked to agree again.
 * A lawyer has to check them before the app is opened to the public.
 *
 * {operator}, {address}, {grievanceName} and {grievanceContact} come from the
 * settings of the installation (VITE_OPERATOR_…, VITE_GRIEVANCE_…).
 */
export interface LegalSection {
  title: string
  text?: string[]
  points?: string[]
}

export interface LegalTexts {
  privacy: LegalSection[]
  terms: LegalSection[]
}

export const legal: LegalTexts = {
  privacy: [
    {
      title: 'Who is responsible',
      text: ['BenefitShare is run by {operator}, {address}. This organisation is responsible for your information.'],
    },
    {
      title: 'What we store',
      points: [
        'Your account: name, mobile number or email, language, and your role (worker, employer, society or agency).',
        'Work: who works where, since when, working days and times, attendance, leave and holidays.',
        'Money: agreed salary, payments, advances, bonuses, and what each side said about them.',
        'What you add yourself: your area, papers and copies of papers, answers about government schemes, income, expenses, savings, requests for help.',
        'What was done: who created or changed an important record, and when.',
      ],
    },
    {
      title: 'What we do not store',
      points: [
        'We never ask for your Aadhaar number, PAN number or bank account number.',
        'We do not follow where you are. Starting work is one tap, without a location.',
        'We do not show advertisements, and we do not sell your information.',
      ],
    },
    {
      title: 'Why we use it',
      text: [
        'We use your information only for what the app does: keeping work and salary records, showing them to the people they belong to, and sending you messages about them.',
        'You decide about everything that is not needed for this. For example: whether agencies may see your area, who can open a copy of your papers, and who gets your Employment Passport.',
      ],
    },
    {
      title: 'Who can see what',
      points: [
        'A worker and a household see the records they share. A household never sees your other homes.',
        'A staffing agency sees the name, the number it entered, and where it placed a worker. Never salary or attendance.',
        'A society sees who works in its homes and the checks it wrote down. Never salary, payments, savings, schemes or requests for help.',
        'A volunteer sees your name and number only after you say yes, and a paper only if you share it.',
        'People with your passport link see exactly what you chose. You can stop a link at any time.',
        'A few people of {operator} can look at records when this is needed to help you or to repair a fault.',
      ],
    },
    {
      title: 'Your papers',
      text: [
        'Copies of papers are kept in a private storage. Nobody can open them with a normal link. You choose one person for one copy, you see when it was opened, and you can take the permission back.',
        'Somebody who already opened a copy may have saved it. Share a copy only with people you trust.',
      ],
    },
    {
      title: 'Companies that help us',
      text: [
        'Supabase stores the data and does the login. SMS codes, and messages if you switch them on, are sent through a phone company and through WhatsApp (Meta). They get your number and the text of the message. Messages do not contain amounts of money or details of a request for help.',
      ],
    },
    {
      title: 'Messages',
      text: ['You always see messages inside the app. Messages on WhatsApp or by SMS come only if you switch them on, and you can switch them off in your profile.'],
    },
    {
      title: 'How long we keep it',
      points: [
        'Records about work and salary are not deleted automatically. Both sides may need them as proof.',
        'Everything only you use (plans, savings, papers, answers) stays until you delete it or close your account.',
        'When you close your account, we delete it 7 days later, as the page “Close my account” explains.',
      ],
    },
    {
      title: 'Your rights',
      points: [
        'See your information: it is in the app, and you can print or download records.',
        'Correct it: change your details, or say that a record is not right. The old and the new value both stay visible.',
        'Take back a permission: passport links, copies of papers, invitations, messages.',
        'Close your account in your profile.',
        'Complain to the person below, and after that to the Data Protection Board of India.',
      ],
    },
    {
      title: 'Questions and complaints',
      text: ['Grievance officer: {grievanceName}. Contact: {grievanceContact}.'],
    },
  ],
  terms: [
    {
      title: 'What BenefitShare is',
      text: [
        'BenefitShare helps domestic workers and the homes they work in to keep records together. It is run by {operator}.',
        'It is a record book. It does not pay salaries, does not employ anybody, does not lend money and does not sell insurance.',
      ],
    },
    {
      title: 'Your account',
      points: [
        'You must be 18 or older.',
        'Use your own name and your own number or email. Do not give your SMS code or your password to anybody.',
        'If you lose your number, tell us, so that nobody else can open your account.',
      ],
    },
    {
      title: 'Records must be true',
      points: [
        'Write down only what really happened.',
        'An entry of one side is not a proof on its own. The app always says who entered it and whether the other side confirmed it.',
        'A wrong entry is cancelled or corrected, never hidden. The history stays visible to both sides.',
        'If you do not agree, say so in the app and talk to each other. {operator} does not decide who is right.',
      ],
    },
    {
      title: 'Money',
      points: [
        'Amounts in the app are records. Money changes hands outside the app.',
        'Savings are your own notes. The app does not hold your money and does not check your bank account.',
        'Help with money is voluntary. It never replaces salary that is owed.',
      ],
    },
    {
      title: 'Government schemes',
      text: [
        'We collect information about schemes with its source and the date we checked it. Rules can change. Only the government decides who gets a scheme. A government form never costs money in this app.',
      ],
    },
    {
      title: 'Societies, agencies and volunteers',
      points: [
        'We look at the details of societies, agencies and volunteers before they can start. This is not a guarantee for what they do.',
        'They may use what they see only for their work here. They may not ask workers for salary details or for money.',
      ],
    },
    {
      title: 'What is not allowed',
      points: [
        'Pretending to be somebody else, or threatening or insulting people.',
        'Collecting information about other people.',
        'Trying to get into accounts or records that are not yours.',
      ],
    },
    {
      title: 'If something does not work',
      text: ['We try to keep the app running and your records safe. We cannot promise that it always works. Print or download records that are important for you.'],
    },
    {
      title: 'Ending',
      text: ['You can close your account at any time. We can stop an account that breaks these rules, and we tell the person why.'],
    },
    {
      title: 'Changes and law',
      text: [
        'If we change something important, the app shows it and asks you again. Indian law applies.',
        'Questions: {grievanceName}, {grievanceContact}. Address: {address}.',
      ],
    },
  ],
}
