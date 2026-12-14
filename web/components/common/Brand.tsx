import staffMark from "../../assets/staff.svg";

export function StaffMark() {
  return <img src={staffMark} alt="" width={32} height={32} />;
}

export function Brand() {
  return (
    <div className="brand">
      <StaffMark />
      <b>TovaHive</b>
    </div>
  );
}
