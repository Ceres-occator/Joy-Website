import { MessageCircle, Phone, MessageSquare, Mail, ExternalLink } from 'lucide-react';
import { CONTACT, dialable } from '@/utils/contact';

export default function ContactPage() {
  return (
    <section className="mx-auto max-w-6xl space-y-20 animate-fadeIn font-sans">
      {/* Intro */}
      <div className="grid gap-12 md:grid-cols-2 items-start">
        <div className="space-y-5">
          <h2 className="text-4xl sm:text-5xl font-semibold tracking-tight text-gray-900 dark:text-gray-100 leading-tight">
            Contact us
          </h2>
          <p className="text-base sm:text-lg text-gray-600 dark:text-gray-300 leading-relaxed max-w-[60ch]">
            Ask about open dates, catering packages or a booking you already made. Messenger is the
            fastest way to reach us.
          </p>
        </div>

        <div className="space-y-2 md:pt-2 md:pl-10 md:border-l border-gray-200 dark:border-gray-800">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">When we answer</h3>
          <p className="text-base text-gray-600 dark:text-gray-300 leading-relaxed">
            We answer questions and check payment receipts every day.
          </p>
          <p className="text-base font-medium text-gray-900 dark:text-gray-100 tabular-nums">
            {CONTACT.supportHours}
          </p>
        </div>
      </div>

      {/* Messenger first: the channel the team answers fastest */}
      <div className="neu-inset p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
        <div className="space-y-1">
          <h3 className="text-xl font-semibold text-gray-900 dark:text-gray-100">Message us on Messenger</h3>
          <p className="text-base text-gray-600 dark:text-gray-300">
            Send your booking code if you have one, so we can find it quickly.
          </p>
        </div>
        <a
          href={CONTACT.messengerUrl}
          target="_blank"
          rel="noreferrer"
          className="neu-btn-primary px-6 py-3 text-base inline-flex items-center justify-center gap-2 shrink-0"
        >
          <MessageCircle className="w-4 h-4" strokeWidth={1.5} /> Open Messenger
        </a>
      </div>

      {/* Other channels */}
      <div className="space-y-8">
        <h3 className="text-2xl font-semibold tracking-tight text-gray-900 dark:text-gray-100">
          Other ways to reach us
        </h3>

        <div className="grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
          <div className="space-y-4 border-t border-gray-200 dark:border-gray-800 pt-5">
            <h4 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Call or text</h4>
            <ul className="space-y-4">
              {CONTACT.phones.map((phone) => (
                <li key={phone} className="space-y-2">
                  <p className="text-base text-gray-900 dark:text-gray-100 tabular-nums">{phone}</p>
                  <div className="flex gap-2">
                    <a
                      href={`tel:${dialable(phone)}`}
                      className="neu-btn flex-1 py-2.5 text-sm font-medium inline-flex items-center justify-center gap-2"
                      aria-label={`Call ${phone}`}
                    >
                      <Phone className="w-4 h-4" strokeWidth={1.5} /> Call
                    </a>
                    <a
                      href={`sms:${dialable(phone)}`}
                      className="neu-btn flex-1 py-2.5 text-sm font-medium inline-flex items-center justify-center gap-2"
                      aria-label={`Text ${phone}`}
                    >
                      <MessageSquare className="w-4 h-4" strokeWidth={1.5} /> Text
                    </a>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-4 border-t border-gray-200 dark:border-gray-800 pt-5">
            <h4 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Email</h4>
            <p className="text-base text-gray-600 dark:text-gray-300 break-words">{CONTACT.email}</p>
            <a
              href={`mailto:${CONTACT.email}`}
              className="neu-btn w-full py-2.5 text-sm font-medium inline-flex items-center justify-center gap-2"
            >
              <Mail className="w-4 h-4" strokeWidth={1.5} /> Send an email
            </a>
          </div>

          <div className="space-y-4 border-t border-gray-200 dark:border-gray-800 pt-5">
            <h4 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Facebook page</h4>
            <p className="text-base text-gray-600 dark:text-gray-300">Photos of past events and news</p>
            <a
              href={CONTACT.facebookUrl}
              target="_blank"
              rel="noreferrer"
              className="neu-btn w-full py-2.5 text-sm font-medium inline-flex items-center justify-center gap-2"
            >
              <ExternalLink className="w-4 h-4" strokeWidth={1.5} /> Visit our page
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
