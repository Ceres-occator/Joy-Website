export default function PrivacyPage() {
  return (
    <div className="mx-auto max-w-3xl sm:px-8 space-y-6 text-sm text-gray-700 leading-relaxed animate-fadeIn font-sans">
      <div>
        <h1 className="text-3xl font-semibold text-gray-900 dark:text-gray-100">Privacy policy</h1>
      </div>

      <section className="neu-card p-6 sm:p-8 space-y-4">
        <p>
          We respect your privacy and only collect the information needed to confirm and manage
          your stay at Joy&apos;s Events and Party Place.
        </p>

        <h2 className="font-semibold text-gray-900 text-base pt-2">Information we collect</h2>
        <ul className="list-disc pl-5 space-y-2 text-gray-600">
          <li>Your full name, phone number, and optional email address.</li>
          <li>A photo of your valid government ID for check-in security.</li>
          <li>Your payment reference number and receipt screenshot.</li>
        </ul>

        <h2 className="font-semibold text-gray-900 text-base pt-2">How we protect your data</h2>
        <p className="text-gray-600">
          Your uploaded ID and payment receipts are stored in a private folder and are only viewed
          by our authorized staff to verify your booking. We never sell or share your personal
          details with third parties.
        </p>
      </section>
    </div>
  );
}