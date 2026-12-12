import { TasksList } from "@/components/TasksList";
import { PageHead } from "@/components/ui-kit";


export default function Tasks() {

	return (
		<>
			<PageHead
				title="Tasks"
				subtitle={`Tasks across your active projects`}
			/>

			<div className="page-body">
				<TasksList
					params={{ active: true }}
				/>
			</div>
		</>
	);
}
