import DollarSign from "../DollarSign/DollarSign";

interface Props {
  value: number;

  /** Also marks a positive value with "+", as a gain or loss shows. */
  signed?: boolean;
}

/** An amount whose sign comes before the dollar sign, such as -$1,234. */
export default function MoneyAmount({ value, signed = false }: Props) {
  const sign = value < 0 ? "-" : signed && value > 0 ? "+" : "";
  return (
    <>
      {sign}
      <DollarSign />
      {Math.abs(value).toLocaleString()}
    </>
  );
}
