import { legalCopy } from './account-copy';

interface LegalPanelProps {
  language: 'tr' | 'en';
  kind: 'privacy' | 'terms';
  onBack: () => void;
  onToggleLanguage: () => void;
}

export function LegalPanel({ language, kind, onBack, onToggleLanguage }: LegalPanelProps) {
  const content = legalCopy[language];
  const title = kind === 'privacy' ? content.privacyTitle : content.termsTitle;
  const paragraphs = kind === 'privacy' ? content.privacy : content.terms;
  return (
    <main className="home-shell">
      <header className="topline">
        <button className="text-button" onClick={onBack}>← {language === 'tr' ? 'GERİ' : 'BACK'}</button>
        <span className="wordmark">V<span>·</span>C</span>
        <button className="language-toggle" onClick={onToggleLanguage}>{language.toUpperCase()} / {language === 'tr' ? 'EN' : 'TR'}</button>
      </header>
      <section className="hero-intro legal-intro">
        <h1>{title}<span className="title-dot">.</span></h1>
      </section>
      <article className="online-panel legal-panel">
        {paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
      </article>
    </main>
  );
}
