import type { DescriptionSection } from "../lib/format";

interface DescriptionBodyProps {
  sections: DescriptionSection[];
}

export function DescriptionBody({ sections }: DescriptionBodyProps) {
  if (sections.length === 0) return null;

  return (
    <div className="description-body">
      {sections.map((section, si) => (
        <section key={si} className="description-section">
          {section.heading ? (
            <h4 className="description-heading">{section.heading}</h4>
          ) : null}
          {section.blocks.map((block, bi) => {
            if (block.kind === "prose") {
              return (
                <p key={bi} className="description-prose">
                  {block.text}
                </p>
              );
            }
            if (block.kind === "list") {
              return (
                <ol key={bi} className="description-list">
                  {block.items.map((item) => (
                    <li key={item.n} value={item.n}>
                      {item.text}
                    </li>
                  ))}
                </ol>
              );
            }
            if (block.kind === "deflist") {
              return (
                <table key={bi} className="description-deftable">
                  <tbody>
                    {block.items.map((item, ii) => (
                      <tr key={ii}>
                        <th scope="row">{item.term}</th>
                        <td>{item.detail}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              );
            }
            return null;
          })}
        </section>
      ))}
    </div>
  );
}
