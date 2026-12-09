import { Header } from "../../components/header";
import { RecordForm } from "../record-form";
import { loadPlanFormData } from "../record-form-data";

interface NewRecordPageProps {
  searchParams: Promise<{ org?: string; personId?: string; startsAt?: string }>;
}

const NewRecordPage = async ({ searchParams }: NewRecordPageProps) => {
  const { org, personId, startsAt } = await searchParams;
  const data = await loadPlanFormData({ org, personId, startsAt });

  return (
    <>
      <Header page="New plan" />
      <div className="flex flex-1 flex-col p-6 pt-0">
        <div className="bg-muted max-w-2xl rounded-2xl p-6">
          <RecordForm mode="create" {...data} />
        </div>
      </div>
    </>
  );
};

export default NewRecordPage;
