export function groupHighRiskStudents(rows) {
  const grouped = new Map();

  rows
    .filter((row) => row.predicted_risk_label === "High")
    .forEach((row) => {
      const key = row.student_id;
      const current = grouped.get(key) || {
        studentId: row.student_id,
        studentName: row.student_name,
        admissionNo: row.admission_no,
        courses: []
      };

      current.courses.push({
        performanceId: row.performance_id,
        courseId: row.course_id,
        termId: row.term_id,
        courseCode: row.course_code,
        courseName: row.course_name,
        academicYear: row.academic_year,
        termName: row.term_name,
        predictedRiskLabel: row.predicted_risk_label,
        riskProbability: Number(row.risk_probability) || 0
      });

      grouped.set(key, current);
    });

  return Array.from(grouped.values())
    .map((student) => ({
      ...student,
      courseCount: student.courses.length,
      maxRiskProbability: Math.max(...student.courses.map((course) => course.riskProbability), 0),
      courses: student.courses.sort((left, right) =>
        `${left.courseCode} ${left.courseName}`.localeCompare(
          `${right.courseCode} ${right.courseName}`
        )
      )
    }))
    .sort((left, right) => {
      if (right.courses.length !== left.courses.length) {
        return right.courses.length - left.courses.length;
      }

      return left.studentName.localeCompare(right.studentName);
    });
}

export function countHighRiskStudents(rows) {
  return groupHighRiskStudents(rows).length;
}
