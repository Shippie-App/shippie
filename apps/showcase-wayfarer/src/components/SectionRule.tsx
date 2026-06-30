interface SectionRuleProps {
  label: string;
}

export function SectionRule({ label }: SectionRuleProps) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '30px 0 16px' }}>
      <div style={{ fontFamily: "'DM Serif Display', serif", fontStyle: 'italic', fontSize: 22, color: '#0e0e0e', whiteSpace: 'nowrap' }}>
        {label}
      </div>
      <div style={{ flex: 1, height: 1, background: '#e2ddd8' }} />
    </div>
  );
}
